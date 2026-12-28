import type { WireWorkout } from '@/api/domains/self-train';
import { endTime, expired, workoutDate, nameLimit } from './calculations';
type WireSet = WireWorkout['exercises'][number]['sets'][number];
export type Row = Omit<WireSet, 'completed_at' | 'failed' | 'reps'> & {
  reps: number | null;
  completed_at: string | null;
  key: number;
  edited?: Partial<Record<'weight_kg' | 'reps', boolean>>;
  saved?: boolean;
  pausedAtCheck?: number;
};
export type Move = { exercise_id: string; note: string | null; sets: Row[] };
export type Rest = { end: number; total: number; trigger: number; round?: number; body: string };
export type Workout = Omit<WireWorkout, 'sync_seq' | 'exercises'> & {
  exercises: Move[];
  nextKey: number;
  expanded?: string | null;
  pausedAt: number | null;
  rest: Rest | null;
  coached?: boolean;
  dayId?: string;
  nameSource?: 'automatic' | 'day' | 'fixed';
  original?: Workout;
};
export type Action =
  | { type: 'name'; name: string | null }
  | { type: 'note'; i: number; note: string }
  | {
      type: 'set';
      i: number;
      j: number;
      values: Partial<Pick<Row, 'reps' | 'weight_kg' | 'rpe' | 'is_warmup' | 'saved'>>;
    }
  | { type: 'fill'; i: number; j: number; direction: 1 | -1; field: 'weight_kg' | 'reps' }
  | { type: 'check'; i: number; j: number; seconds: number | null; body?: string }
  | { type: 'addSet'; i: number }
  | { type: 'removeSet'; i: number; j: number }
  | { type: 'remove'; i: number }
  | { type: 'move'; i: number; to: number }
  | { type: 'add'; moves: Move[] }
  | { type: 'pause' | 'resume' }
  | { type: 'rest'; rest: Rest | null }
  | { type: 'reflection'; field: keyof NonNullable<Workout['reflection']>; value: string };

export function fromWire({ sync_seq, ...wire }: WireWorkout): Workout {
  let key = 0;
  const exercises = wire.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, key: key++ })) }));
  return {
    ...wire,
    nameSource: wire.name === null ? 'automatic' : 'fixed',
    exercises,
    nextKey: key,
    pausedAt: null,
    rest: null,
  };
}
export function toWire(w: Workout): Omit<WireWorkout, 'id' | 'sync_seq'> {
  const {
    revision,
    workout_date,
    name,
    started_at,
    finished_at,
    ended_at,
    paused_seconds,
    backfilled,
    reflection,
  } = w;
  return {
    revision,
    workout_date,
    name,
    started_at,
    finished_at,
    ended_at,
    paused_seconds,
    backfilled,
    reflection,
    exercises: w.exercises
      .map(({ exercise_id, note, sets }) => ({
        exercise_id,
        note,
        sets: sets.flatMap((s) => {
          const { is_warmup, weight_kg, reps, rpe, completed_at } = s;
          return completed_at && reps !== null
            ? [{ is_warmup, weight_kg, reps, rpe, failed: reps === 0, completed_at }]
            : [];
        }),
      }))
      .filter((e) => e.sets.length),
  };
}
export function currentMove(w: Workout) {
  if (w.expanded === undefined) return w.exercises[0];
  return w.exercises.find(e => e.exercise_id === w.expanded) ??
    w.exercises.find(e => e.sets.some(s => !s.completed_at)) ?? w.exercises.at(-1);
}
export const uncheckedWorking = (s: Row) => !s.is_warmup && !s.completed_at;
export const hasUncheckedWorking = (w: Workout) => w.exercises.some(e => e.sets.some(uncheckedWorking));
export const checked = (w: Workout) => w.exercises.flatMap((e) => e.sets.filter((s) => s.completed_at));
type PastSets = { date: string; sets: Row[] }[];
const byExercise = new WeakMap<Workout[], Map<string, PastSets>>();
export function historyFor(history: Workout[], id: string) {
  let index = byExercise.get(history);
  if (!index) {
    index = new Map();
    for (const w of history)
      for (const e of w.exercises) {
        const sets = e.sets.filter((s) => s.completed_at);
        if (!sets.length) continue;
        const rows = index.get(e.exercise_id) ?? [];
        rows.push({ date: w.workout_date, sets });
        index.set(e.exercise_id, rows);
      }
    byExercise.set(history, index);
  }
  return index.get(id) ?? [];
}
function blank(key: number): Row {
  return { key, weight_kg: null, reps: null, rpe: null, is_warmup: false, completed_at: null };
}
export function prefill(ids: string[], history: Workout[]) {
  let key = 0;
  return [...new Set(ids)].slice(0, 30).map((exercise_id) => {
    const last = historyFor(history, exercise_id)[0];
    const sets = last
      ? last.sets.slice(0, 50).map((s) => ({
          ...blank(key++),
          is_warmup: s.is_warmup,
          weight_kg: s.weight_kg,
          reps: s.reps || null,
        }))
      : [blank(key++)];
    return { exercise_id, note: null, sets };
  });
}
export function start(
  id: string,
  ids: string[],
  now: number,
  history: Workout[],
  name?: string | null,
  past?: string,
  dayId?: string,
): Workout {
  const exercises = prefill(ids, history);
  const date = workoutDate(new Date(now));
  return {
    id,
    revision: 1,
    started_at: new Date(now).toISOString(),
    name: name || null,
    nameSource: !name ? 'automatic' : dayId ? 'day' : 'fixed',
    workout_date: past && past < date ? past : date,
    backfilled: !!past && past < date,
    paused_seconds: 0,
    finished_at: null,
    ended_at: null,
    reflection: null,
    exercises,
    pausedAt: null,
    rest: null,
    nextKey: exercises.flatMap((e) => e.sets).length,
    dayId,
  };
}
export function elapsed(w: Workout, now: number) {
  return Math.max(
    0,
    Math.floor(
      ((w.ended_at ? Date.parse(w.ended_at) : (w.pausedAt ?? now)) - Date.parse(w.started_at)) / 1000,
    ) - w.paused_seconds,
  );
}
export function durationMinutes(w: Workout) {
  if (w.backfilled || w.coached || !w.finished_at) return null;
  const end = savedEnd(w)! / 1000;
  return Math.max(1, Math.round((end - Date.parse(w.started_at) / 1000 - w.paused_seconds) / 60));
}
function savedEnd(w: Workout) {
  if (w.ended_at) return Date.parse(w.ended_at);
  if (!w.finished_at) return null;
  return endTime(Date.parse(lastCheck(w) ?? w.finished_at) / 1000, Date.parse(w.finished_at) / 1000) * 1000;
}
function resume(w: Workout, now: number) {
  if (w.pausedAt === null) return;
  const gap = Math.max(0, now - w.pausedAt);
  w.paused_seconds += Math.floor(gap / 1000);
  if (w.rest) w.rest = { ...w.rest, end: w.rest.end + gap };
  w.pausedAt = null;
}
export function edit(source: Workout, a: Action, now: number): Workout {
  const w = {
    ...source,
    revision: source.revision + 1,
    exercises: a.type === 'reflection' ? source.exercises : [...source.exercises],
  };
  const i = 'i' in a ? a.i : -1;
  const ex = w.exercises[i];
  const sets = ex ? [...ex.sets] : [];
  if (i >= 0) {
    if (!ex) return source;
    w.exercises[i] = { ...ex, sets };
  }
  const j = 'j' in a ? a.j : -1;
  const row = sets[j];
  if (j >= 0 && !row) return source;
  switch (a.type) {
    case 'name':
      w.name = a.name?.trim().slice(0, nameLimit()) || null;
      w.nameSource = w.name ? 'fixed' : 'automatic';
      break;
    case 'note':
      w.exercises[i].note = a.note.slice(0, 200) || null;
      break;
    case 'set':
      if (row.completed_at && a.values.reps === null) return source;
      sets[j] = {
        ...row,
        ...a.values,
        edited: {
          ...row.edited,
          ...('weight_kg' in a.values && { weight_kg: true }),
          ...('reps' in a.values && { reps: true }),
        },
      };
      break;
    case 'fill':
      sets.forEach((s, k) => {
        if ((k - j) * a.direction > 0 && !s.completed_at && s.is_warmup === row.is_warmup)
          sets[k] = { ...s, [a.field]: row[a.field], edited: { ...s.edited, [a.field]: true } };
      });
      break;
    case 'addSet': {
      if (sets.length >= 50) return source;
      const last = sets.at(-1);
      sets.push({ ...blank(w.nextKey++), weight_kg: last?.weight_kg ?? null, reps: last?.reps || null });
      break;
    }
    case 'removeSet':
      sets.splice(j, 1);
      break;
    case 'remove':
      w.exercises.splice(i, 1);
      break;
    case 'move':
      w.exercises.splice(a.to, 0, ...w.exercises.splice(i, 1));
      break;
    case 'add':
      for (const e of a.moves)
        if (w.exercises.length < 30 && !w.exercises.some((x) => x.exercise_id === e.exercise_id))
          w.exercises.push({ ...e, sets: e.sets.map((s) => ({ ...s, key: w.nextKey++ })) });
      break;
    case 'check':
      if (row.reps === null) return source;
      if (!row.completed_at) {
        resume(w, now);
        if (!w.backfilled && a.seconds !== null)
          w.rest = { trigger: row.key, round: w.revision, end: now + a.seconds * 1000, total: a.seconds, body: a.body ?? '' };
      }
      sets[j] = {
        ...row,
        pausedAtCheck: row.completed_at ? undefined : w.paused_seconds,
        completed_at: row.completed_at ? null : new Date(now).toISOString(),
      };
      break;
    case 'pause':
      if (!w.backfilled) w.pausedAt ??= now;
      break;
    case 'resume':
      resume(w, now);
      break;
    case 'rest':
      w.rest = a.rest;
      break;
    case 'reflection':
      w.reflection = {
        goal: null,
        achieved: null,
        improve: null,
        ...w.reflection,
        [a.field]: a.value.slice(0, 200) || null,
      };
      break;
  }
  if (w.rest && !checked(w).some((s) => s.key === w.rest?.trigger)) w.rest = null;
  return w;
}
function lastCheck(w: Workout) {
  return (
    checked(w)
      .map((s) => s.completed_at!)
      .sort()
      .at(-1) ?? null
  );
}
function complete(source: Workout, now: number, automatic = false) {
  const w = edit(source, { type: 'resume' }, now);
  const tick = Date.parse(lastCheck(w)!);
  const end = automatic ? tick : endTime(tick / 1000, now / 1000) * 1000;
  if (end < now)
    w.paused_seconds =
      checked(w).findLast((s) => Date.parse(s.completed_at!) === tick)?.pausedAtCheck ??
      source.original?.paused_seconds ??
      source.paused_seconds;
  delete w.original;
  w.finished_at = new Date(now).toISOString();
  w.ended_at = new Date(end).toISOString();
  w.rest = null;
  w.exercises = w.exercises
    .map((e) => ({ ...e, sets: e.sets.filter((s) => s.completed_at) }))
    .filter((e) => e.sets.length);
  return w;
}
export function finish(
  source: Workout,
  now: number,
): { missing: [number, number] } | { workout: Workout; filled: number; didFill: boolean; draft: Move[] } {
  // Only a pending working set triggers Complete All (including the saved preference).
  const fillAll = hasUncheckedWorking(source);
  let filled = 0;
  let didFill = false;
  const exercises: Move[] = [];
  for (const [i, e] of source.exercises.entries()) {
    const sets: Row[] = [];
    for (const [j, s] of e.sets.entries()) {
      if (s.completed_at || (s.is_warmup && !fillAll)) {
        sets.push(s);
        continue;
      }
      if (s.reps === null && (s.weight_kg !== null || s.rpe !== null)) return { missing: [i, j] };
      if (s.reps !== null) {
        didFill = true;
        if (!s.is_warmup) filled++;
        sets.push({
          ...s,
          pausedAtCheck:
            source.paused_seconds +
            (source.pausedAt === null ? 0 : Math.max(0, Math.floor((now - source.pausedAt) / 1000))),
          completed_at: new Date(now).toISOString(),
        });
      } else sets.push(s);
    }
    exercises.push({ ...e, sets });
  }
  if (!didFill && !checked(source).length) return { missing: [0, 0] };
  return { workout: complete({ ...source, exercises }, now), filled, didFill, draft: exercises };
}
export function completionDraft(w: Workout, exercises: Move[], now: number) {
  if (w.workout_date === workoutDate(new Date(now)) && exercises.some(e => !e.sets.length || e.sets.some(r => !r.completed_at)))
    return { date: w.workout_date, exercises };
}
export function foreground(w: Workout, now: number) {
  if (w.finished_at || !expired(w.started_at, lastCheck(w), new Date(now))) return w;
  if (!checked(w).length) return null;
  return complete(w, now, true);
}
export function reopen(w: Workout, now: number, draft?: Move[]) {
  // Keep blank slots local. Fill the practiced slots in server order, including null notes.
  const moves = [...w.exercises];
  for (const [index, local] of (draft ?? []).entries()) {
    const i = moves.findIndex(e => e.exercise_id === local.exercise_id);
    if (i < 0) {
      const sets = local.sets.filter(row => !row.completed_at);
      if (sets.length || !local.sets.length) moves.splice(index, 0, { ...local, sets });
      continue;
    }
    const saved = moves[i];
    let j = 0;
    const sets = local.sets.flatMap(row => row.completed_at ? saved.sets[j++] ?? [] : row);
    moves[i] = { ...saved, sets: sets.concat(saved.sets.slice(j)) };
  }
  let nextKey = 0;
  const exercises = moves.map(e => ({ ...e, sets: e.sets.map(row => ({ ...row, key: nextKey++ })) }));
  return edit(
    { ...w, exercises, nextKey, original: w, pausedAt: savedEnd(w), finished_at: null, ended_at: null },
    { type: 'resume' },
    now,
  );
}
