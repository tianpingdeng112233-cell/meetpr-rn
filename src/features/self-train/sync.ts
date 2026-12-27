import {
  ChangeSchema,
  type Change,
  type Mode,
  type Day,
  type PrEntry,
  type Profile,
  type selfApi,
} from '@/api/domains/self-train';
import { fromWire, toWire, type Workout } from './engine';
import type { Catalog } from './history';

export type State = {
  ready: boolean;
  available: boolean;
  choice: boolean;
  mode: Mode;
  modePending: boolean;
  active: Workout | null;
  workouts: Record<string, Workout>;
  coached: Workout[];
  catalog: Catalog;
  days: Day[];
  entries: PrEntry[];
  cursor: number;
  pending: Record<string, number>;
  daysPending: Record<string, Day | null>;
  prPending: Record<string, PrEntry>;
  always: boolean;
};
export function initial(): State {
  return {
    ready: false,
    available: false,
    choice: false,
    mode: 'coached',
    modePending: false,
    active: null,
    workouts: {},
    coached: [],
    catalog: {},
    days: [],
    entries: [],
    cursor: 0,
    pending: {},
    daysPending: {},
    prPending: {},
    always: false,
  };
}
export function profile(s: State, p: Profile) {
  const days = p.days
    .filter((d) => !(d.id in s.daysPending))
    .concat(Object.values(s.daysPending).filter((d): d is Day => !!d));
  const entries = p.pr_entries.filter((e) => !(e.id in s.prPending)).concat(Object.values(s.prPending));
  return {
    ...s,
    available: true,
    mode: s.modePending ? s.mode : p.training_mode,
    choice: !s.modePending && p.needs_choice,
    days: days.sort((a, b) => a.position - b.position),
    entries,
    catalog: p.exercises.length
      ? { ...s.catalog, ...Object.fromEntries(p.exercises.map((e) => [e.id, e])) }
      : s.catalog,
  };
}
export function local(s: State, id: string) {
  return s.active?.id === id ? s.active : s.workouts[id];
}
export function accept(s: State, c: Change, force = false): State {
  const old = local(s, c.id);
  if (!force && (s.pending[c.id] || (old && old.revision >= c.revision))) return s;
  const workouts = { ...s.workouts },
    pending = { ...s.pending };
  delete pending[c.id];
  delete workouts[c.id];
  let active = s.active?.id === c.id ? null : s.active;
  if (!('deleted' in c)) {
    const w = fromWire(c);
    if (w.finished_at) workouts[c.id] = w;
    else if (!active || (Date.parse(w.started_at) > Date.parse(active.started_at) && !pending[active.id]))
      active = w;
  }
  return { ...s, active, pending, workouts };
}
export async function sendWorkout(api: typeof selfApi, s: State, id: string) {
  const w = local(s, id);
  const revision = s.pending[id];
  try {
    if (w) await api.put(id, toWire(w));
    else await api.remove(id, revision);
  } catch (error) {
    const response = error as { status?: number; envelope?: { current?: unknown } };
    if (response.status !== 409) throw error;
    const current = ChangeSchema.parse(response.envelope?.current);
    if (current.id !== id) throw error;
    return (latest: State) => {
      if (latest.pending[id] !== revision) return latest;
      if (latest.active?.id !== id) return accept(latest, current, true);
      const next = Math.max(current.revision, revision) + 1;
      return {
        ...latest,
        active: { ...latest.active, revision: next },
        pending: { ...latest.pending, [id]: next },
      };
    };
  }
  return (latest: State) => {
    if (latest.pending[id] !== revision) return latest;
    const pending = { ...latest.pending };
    delete pending[id];
    return { ...latest, pending };
  };
}
export type Disk = {
  getItem(key: string): Promise<string | null>;
  multiSet(pairs: [string, string][]): Promise<unknown>;
};
// Keep large history/catalog rows out of the hot path and under Android's CursorWindow limit.
const large = ['catalog', 'workouts', 'coached'] as const;
export class Storage {
  constructor(
    private prefix: string,
    private disk: Disk,
  ) {}
  private sizes: Record<string, number> = {};
  async read() {
    const raw = await this.disk.getItem(this.prefix);
    if (!raw) return initial();
    const { sizes, ...data } = JSON.parse(raw);
    this.sizes = sizes;
    for (const field of large) {
      const n = sizes[field] ?? 0;
      if (!n) continue;
      const parts = await Promise.all(
        Array.from({ length: n }, (_, i) => this.disk.getItem(this.prefix + '.' + field + i)),
      );
      if (parts.some((p) => p === null)) throw Error('Incomplete self-train storage');
      data[field] = JSON.parse(parts.join(''));
    }
    return { ...initial(), ...data, choice: false } as State;
  }
  async write(old: State, next: State) {
    const sizes = { ...this.sizes };
    const rows: [string, string][] = [];
    const { catalog, workouts, coached, ...data } = next;
    for (const field of large) {
      if (old[field] === next[field] && sizes[field]) continue;
      const json = JSON.stringify({ catalog, workouts, coached }[field]);
      const length = 250000;
      sizes[field] = Math.ceil(json.length / length);
      for (let i = 0; i < Math.max(this.sizes[field] ?? 0, sizes[field]); i++)
        rows.push([this.prefix + '.' + field + i, json.slice(i * length, (i + 1) * length)]);
    }
    rows.push([this.prefix, JSON.stringify({ ...data, sizes })]);
    await this.disk.multiSet(rows);
    this.sizes = sizes;
  }
}
