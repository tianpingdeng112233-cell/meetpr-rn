import { Directory, File, Paths } from 'expo-file-system';
import { initial, type State } from './sync';
import { newest } from './history';

export type Disk = {
  getItem(key: string): Promise<string | null>;
  multiSet(pairs: [string, string][]): Promise<unknown>;
};

function files(prefix: string) {
  const directory = new Directory(Paths.document, prefix + '.data');
  const file = (name: string) => new File(directory, name);
  return {
    list: () => (directory.exists ? directory.list().map((f) => f.name) : []),
    read: (name: string) => file(name).text(),
    remove: (name: string) => file(name).delete(),
    stage(name: string, value: string) {
      if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
      const temp = file(name + '.tmp');
      temp.write(value);
      return () => temp.rename(name);
    },
  };
}

type Commit = Pick<State, 'active' | 'pending' | 'daysPending' | 'prPending' | 'modePending'> & {
  version: number;
  count: number;
  removed?: string[];
};
const fields = ['available', 'mode', 'always', 'cursor', 'days', 'entries', 'catalog', 'deleted'] as const;
type Collection = 'workouts' | 'drafts' | 'coached';
type Changes = Map<string, string>;

function changes(old: State, next: State, workoutIds: Set<string>) {
  const rows: Changes = new Map();
  for (const field of fields) {
    if (old[field] === next[field]) continue;
    const value = JSON.stringify(next[field]);
    if (value !== JSON.stringify(old[field])) rows.set(field, value);
  }
  function compare(kind: Collection, before: Record<string, unknown>, after: Record<string, unknown>) {
    if (before === after) return;
    for (const id of kind === 'workouts'
      ? workoutIds
      : new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (before[id] === after[id]) continue;
      const value = JSON.stringify(after[id] ?? null);
      if (kind !== 'coached' || JSON.stringify(before[id]) !== value) rows.set(kind + '-' + id, value);
    }
  }
  compare('workouts', old.workouts, next.workouts);
  compare('drafts', old.drafts, next.drafts);
  if (old.coached !== next.coached)
    compare(
      'coached',
      Object.fromEntries(old.coached.map((w) => [w.id, w])),
      Object.fromEntries(next.coached.map((w) => [w.id, w])),
    );
  return rows;
}

// A version becomes visible only with the matching pending queue. Keep the old files
// until that commit succeeds. Recovery ignores both unfinished and uncommitted writes.
export class Storage {
  private version = 0;
  private latest = new Map<string, string>();
  private dirty = false;
  private data?: ReturnType<typeof files>;
  constructor(
    private prefix: string,
    private disk: Disk,
    private demo = false,
  ) {
    if (!demo) this.data = files(prefix);
  }
  private removed: string[] = [];
  private legacyNulls = new Set<string>();
  private marker?: string;
  private recover(validateCount?: number) {
    const data = this.data!;
    const keep = new Map<string, string>();
    const names = data.list();
    const backup = 'commit.' + this.version;
    if (this.marker && !names.includes(backup)) data.stage(backup, this.marker)();
    for (const name of names) {
      const separator = name.lastIndexOf('.');
      const key = name.slice(0, separator);
      const version = Number(name.slice(separator + 1));
      if (version <= this.version && version > Number(keep.get(key)?.slice(separator + 1) ?? 0))
        keep.set(key, name);
    }
    for (const key of this.removed) keep.delete(key);
    keep.delete('commit');
    if (validateCount !== undefined && keep.size !== validateCount)
      throw Error('Incomplete self-train storage');
    const retained = new Set(keep.values());
    retained.add(backup);
    this.latest = keep;
    return () => {
      for (const name of names) if (!retained.has(name)) data.remove(name);
      this.dirty = false;
    };
  }
  async read(): Promise<State> {
    const raw = await this.disk.getItem(this.prefix);
    if (this.demo) return raw ? JSON.parse(raw) : initial();
    const names = this.data!.list();
    if (raw === null && names.every((name) => name === 'commit.1.tmp')) return initial();
    const latest = names.reduce(
      (max, name) => (/^commit\.\d+$/.test(name) ? Math.max(max, Number(name.slice(7))) : max),
      0,
    );
    let marker = raw;
    let hot: Commit | null = null;
    try {
      hot = raw ? JSON.parse(raw) : null;
    } catch {
      /* try the independent backup */
    }
    const hotVersion = hot && Number.isSafeInteger(hot.version) ? hot.version : 0;
    if (
      names.some(
        (name) =>
          /^commit\.\d+\.tmp$/.test(name) && Number(name.split('.')[1]) > Math.max(latest, hotVersion),
      )
    )
      throw Error('Ambiguous interrupted commit');
    if (latest > hotVersion) {
      marker = await this.data!.read('commit.' + latest);
    }
    // Without either marker the legacy files cannot tell us which writes succeeded.
    if (!marker) throw Error('Missing self-train commit');
    const commit: Commit = JSON.parse(marker);
    if (
      !commit ||
      !Number.isSafeInteger(commit.version) ||
      commit.version < 1 ||
      commit.version < latest ||
      !commit.pending ||
      !commit.daysPending ||
      !commit.prPending
    )
      throw Error('Invalid commit');
    this.version = commit.version;
    this.removed = commit.removed ?? [];
    this.marker = marker;
    if (!Number.isSafeInteger(commit.count) || commit.count < 0) throw Error('Invalid self-train count');
    const cleanup = this.recover(commit.count);
    const { active, pending, modePending, daysPending, prPending } = commit;
    const state = { ...initial(), active, pending, modePending, daysPending, prPending, ready: true };
    const records = [...this.latest];
    for (let i = 0; i < records.length; i += 32) {
      await Promise.all(
        records.slice(i, i + 32).map(async ([key, name]) => {
          const value = JSON.parse(await this.data!.read(name));
          if (value === null) {
            this.legacyNulls.add(key);
            return;
          }
          if (key.startsWith('workouts-')) state.workouts[value.id] = value;
          else if (key.startsWith('coached-')) state.coached.push(value);
          else if (key.startsWith('drafts-')) state.drafts[key.slice(7)] = value;
          else if (fields.some((f) => f === key)) Object.assign(state, { [key]: value });
        }),
      );
    }
    state.coached.sort(newest);
    if (raw !== marker) await this.disk.multiSet([[this.prefix, marker]]);
    cleanup();
    return state;
  }

  async write(old: State, next: State, workoutIds: Set<string>) {
    if (this.demo) {
      await this.disk.multiSet([[this.prefix, JSON.stringify(next)]]);
      return;
    }
    if (!this.version) {
      // A failed first transaction must be distinguishable from an older
      // installation whose commit marker was lost.
      const empty: Commit = {
        version: 1,
        count: 0,
        active: null,
        pending: {},
        modePending: false,
        daysPending: {},
        prPending: {},
      };
      const baseline = JSON.stringify(empty);
      this.data!.stage('commit.1', baseline)();
      this.marker = baseline;
      this.version = 1;
    }
    if (this.dirty) {
      const cleanup = this.recover();
      cleanup();
    }
    const rows = changes(old, next, workoutIds);
    for (const key of this.legacyNulls) if (!rows.has(key)) rows.set(key, 'null');
    const version = this.version + 1;
    let count = this.latest.size;
    const removed: string[] = [];
    this.dirty = true;
    for (const [key, value] of rows) {
      if (value === 'null') {
        removed.push(key);
        if (this.latest.has(key)) count--;
        continue;
      }
      if (!this.latest.has(key)) count++;
      this.data!.stage(key + '.' + version, value)();
    }
    const { active, pending, modePending, daysPending, prPending } = next;
    const commit: Commit = { active, pending, modePending, daysPending, prPending, version, count, removed };
    const marker = JSON.stringify(commit);
    const publish = this.data!.stage('commit.' + version, marker);
    try {
      await this.disk.multiSet([[this.prefix, marker]]);
    } catch (error) {
      // A rejected hot write is known not to have committed. A crash in this
      // interval instead leaves an ambiguous marker, retained for recovery.
      this.data!.remove('commit.' + version + '.tmp');
      throw error;
    }
    this.marker = marker;
    this.legacyNulls.clear();
    this.version = version;
    this.removed = removed;
    try {
      try {
        publish();
      } catch {
        // Retry a transient rename before giving up the independent copy.
        publish();
      }
      this.dirty = false;
      if (version > 1) this.data!.remove('commit.' + (version - 1));
    } catch {
      // The hot commit already succeeded. Keep its predecessors until recovery.
      this.dirty = true;
      return;
    }
    for (const key of rows.keys()) {
      const previous = this.latest.get(key);
      if (rows.get(key) === 'null') this.latest.delete(key);
      else this.latest.set(key, key + '.' + version);
      if (previous) {
        try {
          this.data!.remove(previous);
        } catch {
          this.dirty = true;
        }
      }
    }
  }
}
