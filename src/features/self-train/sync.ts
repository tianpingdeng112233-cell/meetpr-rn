import { ChangeSchema, type Change, type Mode, type Day, type PrEntry, type Profile, type selfApi } from '@/api/domains/self-train';
import { fromWire, toWire, type Workout } from './engine';
import type { CalendarMode } from '../workout-calendar';
import type { Catalog } from './history';

type Mark = { dirty: boolean; generation: number };
export type Kind = 'days' | 'entries';
export type State = {
  calendar: CalendarMode;
  damaged?: boolean;
  marks: Record<Kind, Record<string, Mark>>;
  ready: boolean;
  available: boolean;
  choice: boolean;
  mode: Mode;
  modePending: boolean;
  active: Workout | null;
  drafts: Record<string, { date: string; exercises: Workout['exercises'] }>;
  workouts: Record<string, Workout>;
  coached: Workout[];
  catalog: Catalog;
  days: Day[];
  entries: PrEntry[];
  cursor: number;
  deleted: Record<string, number>;
  // Sparse in-memory index derived from revision > acked. Never serialized separately.
  pending: Record<string, { revision: number; acked: number; remote?: Change }>;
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
    drafts: {},
    workouts: {},
    coached: [],
    catalog: {},
    days: [],
    entries: [],
    cursor: 0,
    pending: {},
    deleted: {},
    marks: { days: {}, entries: {} },
    calendar: 'names',
    always: false,
  };
}
export function mark(s: State, kind: Kind, id: string, dirty = true) {
  const rows = s.marks[kind];
  return { ...s.marks, [kind]: { ...rows, [id]: { dirty, generation: (rows[id]?.generation ?? 0) + 1 } } };
}
export function profile(s: State, p: Profile, since: State) {
  function merge<T extends { id: string }>(kind: Kind, incoming: T[], current: T[]) {
    const changed = ({ id }: T) => s.marks[kind][id]?.dirty || s.marks[kind][id] !== since.marks[kind][id];
    return incoming.filter((row) => !changed(row)).concat(current.filter(changed));
  }
  return {
    ...s,
    available: true,
    mode: s.modePending ? s.mode : p.training_mode,
    choice: !s.modePending && p.needs_choice,
    days: merge('days', p.days, s.days).sort((a, b) => a.position - b.position),
    entries: merge('entries', p.pr_entries, s.entries),
    catalog: p.exercises.length ? { ...s.catalog, ...Object.fromEntries(p.exercises.map((e) => [e.id, e])) } : s.catalog,
  };
}
export function local(s: State, id: string) {
  return s.active?.id === id ? s.active : s.workouts[id];
}
export function enqueue(s: State, id: string, revision: number) {
  const previous = s.pending[id] ?? { acked: local(s, id)?.revision ?? s.deleted[id] ?? 0 };
  return { ...s.pending, [id]: { ...previous, revision } };
}

// Copy once per page, including when applying a single deferred update after a PUT.
export function accept(s: State, page: Change[], force = false): State {
  if (!page.length) return s;
  const next = { ...s, workouts: { ...s.workouts }, deleted: { ...s.deleted }, pending: { ...s.pending }, drafts: { ...s.drafts } };
  for (const c of page) {
    const { id, revision } = c;
    const queued = next.pending[id];
    if (!force && queued) {
      if (revision > (queued.remote?.revision ?? queued.acked)) next.pending[id] = { ...queued, remote: c };
      continue;
    }
    if (s.active?.id === id || (!force && revision <= (next.workouts[id]?.revision ?? next.deleted[id] ?? 0))) continue;
    delete next.pending[id];
    delete next.workouts[id];
    delete next.deleted[id];
    if ('deleted' in c) {
      next.deleted[id] = revision;
      delete next.drafts[id];
    } else next.workouts[id] = fromWire(c);
  }
  return next;
}
export async function sendWorkout(api: typeof selfApi, s: State, id: string) {
  const w = local(s, id);
  const { revision } = s.pending[id];
  let conflict: Change | undefined;
  try {
    if (w) await api.put(id, toWire(w));
    else await api.remove(id, revision);
  } catch (error) {
    const response = error as { status?: number; envelope?: { current?: unknown } };
    if (response.status !== 409) throw error;
    conflict = ChangeSchema.parse(response.envelope?.current);
    if (conflict.id !== id) throw error;
  }
  return (latest: State): State => {
    const item = latest.pending[id];
    if (!item || item.revision !== revision) return latest;
    const remote = item.remote && item.remote.revision > (conflict?.revision ?? revision) ? item.remote : conflict;
    if (remote) {
      if (latest.active?.id !== id) return accept(latest, [remote], true);
      const next = Math.max(revision, remote.revision) + 1;
      return {
        ...latest,
        active: { ...latest.active, revision: next },
        pending: { ...latest.pending, [id]: { revision: next, acked: remote.revision } },
      };
    }
    const pending = { ...latest.pending };
    delete pending[id];
    return { ...latest, pending };
  };
}
