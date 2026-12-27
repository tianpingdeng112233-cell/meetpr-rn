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
    write(name: string, value: string) {
      if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
      const temp = file(name + '.tmp');
      temp.write(value);
      temp.rename(name);
    },
  };
}

type Commit = Pick<State, 'active' | 'pending' | 'daysPending' | 'prPending' | 'modePending'> & {
  version: number;
  count: number;
};
const fields = ['available', 'mode', 'always', 'cursor', 'days', 'entries', 'catalog', 'deleted'] as const;
type Collection = 'workouts' | 'drafts' | 'coached';
type Changes = Map<string, string>;

function changes(old: State, next: State) {
  const rows: Changes = new Map();
  for (const field of fields) {
    if (old[field] === next[field]) continue;
    const value = JSON.stringify(next[field]);
    if (value !== JSON.stringify(old[field])) rows.set(field, value);
  }
  function compare(kind: Collection, before: Record<string, unknown>, after: Record<string, unknown>) {
    if (before === after) return;
    for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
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
  private recover() {
    const data = this.data!;
    const keep = new Map<string, string>();
    const names = data.list();
    for (const name of names) {
      const separator = name.lastIndexOf('.');
      const key = name.slice(0, separator);
      const version = Number(name.slice(separator + 1));
      if (version <= this.version && version > Number(keep.get(key)?.slice(separator + 1) ?? 0))
        keep.set(key, name);
    }
    const retained = new Set(keep.values());
    for (const name of names) if (!retained.has(name)) data.remove(name);
    this.latest = keep;
    this.dirty = false;
  }
  async read(): Promise<State> {
    const raw = await this.disk.getItem(this.prefix);
    if (this.demo) return raw ? JSON.parse(raw) : initial();
    const commit: Commit | null = raw ? JSON.parse(raw) : null;
    if (commit && (!Number.isSafeInteger(commit.version) || commit.version < 1))
      throw Error('Invalid commit');
    this.version = commit?.version ?? 0;
    this.recover();
    if (!commit) return initial();
    const { version, count, ...pending } = commit;
    if (!version || this.latest.size !== count) throw Error('Incomplete self-train storage');
    const state = { ...initial(), ...pending, ready: true };
    const records = [...this.latest];
    for (let i = 0; i < records.length; i += 32) {
      await Promise.all(
        records.slice(i, i + 32).map(async ([key, name]) => {
          const value = JSON.parse(await this.data!.read(name));
          if (value === null) return;
          if (key.startsWith('workouts-')) state.workouts[value.id] = value;
          else if (key.startsWith('coached-')) state.coached.push(value);
          else if (key.startsWith('drafts-')) state.drafts[key.slice(7)] = value;
          else if (fields.some((f) => f === key)) Object.assign(state, { [key]: value });
        }),
      );
    }
    state.coached.sort(newest);
    return state;
  }

  async write(old: State, next: State) {
    if (this.demo) {
      await this.disk.multiSet([[this.prefix, JSON.stringify(next)]]);
      return;
    }
    if (this.dirty) this.recover();
    const rows = changes(old, next);
    const version = this.version + 1;
    let count = this.latest.size;
    this.dirty = true;
    for (const [key, value] of rows) {
      if (!this.latest.has(key)) count++;
      this.data!.write(key + '.' + version, value);
    }
    const { active, pending, modePending, daysPending, prPending } = next;
    const commit: Commit = { active, pending, modePending, daysPending, prPending, version, count };
    await this.disk.multiSet([[this.prefix, JSON.stringify(commit)]]);
    this.version = version;
    this.dirty = false;
    for (const key of rows.keys()) {
      const previous = this.latest.get(key);
      this.latest.set(key, key + '.' + version);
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
