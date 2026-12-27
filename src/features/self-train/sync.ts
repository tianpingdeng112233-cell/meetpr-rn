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
  drafts: Record<string, { date: string; exercises: Workout['exercises'] }>;
  workouts: Record<string, Workout>;
  coached: Workout[];
  catalog: Catalog;
  days: Day[];
  entries: PrEntry[];
  cursor: number;
  deleted: Record<string, number>;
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
    drafts: {},
    workouts: {},
    coached: [],
    catalog: {},
    days: [],
    entries: [],
    cursor: 0,
    pending: {},
    deleted: {},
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
  if (s.active?.id === c.id) return s;
  if (!force && (s.deleted[c.id] >= c.revision || s.pending[c.id] || (old && old.revision >= c.revision)))
    return s;
  const workouts = { ...s.workouts },
    pending = { ...s.pending };
  delete pending[c.id];
  delete workouts[c.id];
  let active = s.active?.id === c.id ? null : s.active;
  if (!('deleted' in c)) {
    const w = fromWire(c);
    if (w.finished_at) workouts[c.id] = w;
    else if (!active && !old) active = w;
    else if (w.exercises.some((e) => e.sets.length)) workouts[c.id] = w;
  }
  const deleted = 'deleted' in c ? { ...s.deleted, [c.id]: c.revision } : s.deleted;
  const drafts = { ...s.drafts };
  delete drafts[c.id];
  return { ...s, active, pending, workouts, deleted, drafts };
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
