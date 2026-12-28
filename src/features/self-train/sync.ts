import { ChangeSchema, type Change, type Mode, type Day, type PrEntry, type Profile, type WireWorkout, type selfApi } from '@/api/domains/self-train';
import { fromWire, toWire, type Row, type Workout } from './engine';
import type { CalendarMode } from '../workout-calendar';
import type { Catalog } from './history';

type Mark = { dirty: boolean; generation: number };
export type Kind = 'days' | 'entries';
type Draft = { date: string; exercises: Workout['exercises'] };
export type Undo = {
  kind: 'switch' | 'complete';
  targetId: string;
  before: Workout;
  priorDraft?: Draft;
  highest: number;
};
export type State = {
  undo?: Undo;
  calendar: CalendarMode;
  damaged?: boolean;
  marks: Record<Kind, Record<string, Mark>>;
  ready: boolean;
  available: boolean;
  choice: boolean;
  mode: Mode;
  modePending: boolean;
  active: Workout | null;
  drafts: Record<string, Draft>;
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
  const reuse = <T>(previous: T, next: T) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
  return {
    ...s,
    available: true,
    mode: s.modePending ? s.mode : p.training_mode,
    choice: !s.modePending && p.needs_choice,
    days: reuse(s.days, merge('days', p.days, s.days).sort((a, b) => a.position - b.position)),
    entries: reuse(s.entries, merge('entries', p.pr_entries, s.entries)),
    catalog: p.exercises.length ? reuse(s.catalog, { ...s.catalog, ...Object.fromEntries(p.exercises.map((e) => [e.id, e])) }) : s.catalog,
  };
}
export function local(s: State, id: string) {
  return s.active?.id === id ? s.active : s.workouts[id];
}
export function highest(s: State, id: string) {
  const item = s.pending[id];
  return Math.max(local(s, id)?.revision ?? 0, s.deleted[id] ?? 0, item?.revision ?? 0, item?.acked ?? 0, item?.remote?.revision ?? 0);
}
export function enqueue(s: State, id: string, revision: number) {
  const previous = s.pending[id] ?? { acked: local(s, id)?.revision ?? s.deleted[id] ?? 0 };
  return { ...s.pending, [id]: { ...previous, revision } };
}

// Remote rows have no stable keys. Timestamps can repeat when Complete All
// checks several sets together, so compare the full multiset, not the last tick.
const checkKey = (exerciseId: string, at: string) => exerciseId + ':' + Date.parse(at);
function checkTimes(w: { exercises: { exercise_id: string; sets: { completed_at: string | null }[] }[] }) {
  return w.exercises.flatMap(e => e.sets.flatMap(row =>
    row.completed_at ? [checkKey(e.exercise_id, row.completed_at)] : [],
  )).sort();
}

function rowsByCheck(w: Workout) {
  const groups = new Map<string, Row[]>();
  for (const move of w.exercises) {
    for (const row of move.sets) {
      if (!row.completed_at) continue;
      const key = checkKey(move.exercise_id, row.completed_at);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }
  }
  return groups;
}

function matchClips(pairs: Map<Row, Row>, rows: Row[], candidates: Row[], matches: (old: Row, row: Row) => boolean) {
  const unmatched: Row[] = [];
  for (const row of rows) {
    const index = candidates.findIndex(old => matches(old, row));
    if (index < 0) {
      unmatched.push(row);
      continue;
    }
    const [old] = candidates.splice(index, 1);
    pairs.set(old, row);
  }
  return unmatched;
}

export function matchedSets(previous: Workout, workout: Workout) {
  const pairs = new Map<Row, Row>();
  if (previous.id !== workout.id) return pairs;
  const local = rowsByCheck(previous);
  for (const [key, rows] of rowsByCheck(workout)) {
    const candidates = local.get(key);
    if (!candidates) continue;
    // Complete All can stamp several sets together. Reserve unchanged sets
    // (even unfilmed ones) before matching edits, then allow a change of kind.
    const edited = matchClips(pairs, rows, candidates, (old, row) => old.is_warmup === row.is_warmup &&
      old.weight_kg === row.weight_kg && old.reps === row.reps && old.rpe === row.rpe);
    const reclassified = matchClips(pairs, edited, candidates, (old, row) => old.is_warmup === row.is_warmup);
    matchClips(pairs, reclassified, candidates, () => true);
  }
  return pairs;
}

function mergeWorkout(remote: WireWorkout, previous?: Workout) {
  const workout = fromWire(remote);
  if (!previous?.exercises.some(move => move.sets.some(row => row.videoUri))) return workout;
  for (const [old, row] of matchedSets(previous, workout)) {
    if (old.videoUri) row.videoUri = old.videoUri;
  }
  return workout;
}

// Copy once per page, including when applying a single deferred update after a PUT.
export function accept(s: State, page: Change[], force = false): State {
  if (!page.length) return s;
  const next = { ...s, workouts: { ...s.workouts }, deleted: { ...s.deleted }, pending: { ...s.pending }, drafts: { ...s.drafts } };
  for (const c of page) {
    const { id, revision } = c;
    const queued = next.pending[id];
    const previous = next.workouts[id];
    if (next.undo?.kind === 'complete' && next.undo.targetId === id && previous &&
        (force || revision > Math.max(queued?.remote?.revision ?? 0, previous.revision)) &&
        ('deleted' in c || JSON.stringify(checkTimes(previous)) !== JSON.stringify(checkTimes(c)))) {
      next.undo = undefined;
    }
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
    } else next.workouts[id] = mergeWorkout(c, previous);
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
    if (!item) return latest;
    // A response to an older write cannot acknowledge its replacement, but
    // the server's higher revision still counts just like an incremental pull.
    if (item.revision !== revision) return conflict ? accept(latest, [conflict]) : latest;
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
