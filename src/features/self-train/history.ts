import { dayRange } from '@/domain/plan/workout-date-policy';
import type { Exercise } from '@/api/domains/exercises';
import type { SetLog } from '@/api/domains/sets';
import type { PrEntry } from '@/api/domains/self-train';
import { resolveCompetitionLiftFamily } from '@/domain/e1rm/competition-lift-resolver';
import { E1RM_POLICY } from '@/domain/e1rm/constants';
import type { LiftFamily } from '@/domain/e1rm/types';
import { workoutDate, estimate, replay, rolling, type LiftPoints, type PrEvent } from './calculations';
import { checked, start, type Workout, type Row, type Move } from './engine';

export type Catalog = Record<string, Exercise>;
export function newest(a: Workout, b: Workout) {
  return b.workout_date.localeCompare(a.workout_date) || Date.parse(b.started_at) - Date.parse(a.started_at);
}
export function coachedHistory(logs: SetLog[]) {
  const days = new Map<string, Workout>();
  for (const log of [...logs].sort(
    (a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at) || a.set_index - b.set_index,
  )) {
    if ((!log.completed && !log.failed) || log.assumed || log.filled_by) continue;
    const date = log.logged_date;
    let w = days.get(date);
    if (!w) {
      w = start('coach-' + date, [], Date.parse(log.logged_at), []);
      w.coached = true;
      w.workout_date = date;
      days.set(date, w);
    }
    w.finished_at = w.ended_at = log.logged_at;
    let exercise = w.exercises.find((e) => e.exercise_id === log.exercise_id);
    if (!exercise) {
      exercise = { exercise_id: log.exercise_id, note: null, sets: [] };
      w.exercises.push(exercise);
    }
    exercise.sets.push({
      key: w.nextKey++,
      is_warmup: !!log.is_warmup,
      weight_kg: log.weight_kg === null ? null : Number(log.weight_kg),
      reps: log.failed ? 0 : log.reps,
      rpe: log.rpe === null ? null : Number(log.rpe),
      completed_at: log.logged_at,
    });
  }
  return [...days.values()].sort(newest);
}
function eventTime(w: Workout, s: Row) {
  const { start, end } = dayRange(w.workout_date);
  return new Date(
    Math.max(start.getTime(), Math.min(end.getTime() - 1, Date.parse(s.completed_at!))),
  ).toISOString();
}
export const successful = (s: Row) => !!s.completed_at && !s.is_warmup && !!s.reps && !!s.weight_kg;
function prEvents(workouts: Workout[], catalog: Catalog, entries: PrEntry[], lift: LiftFamily) {
  const events: PrEvent[] = entries
    .filter((p) => p.lift === lift)
    .map((p) => ({ manual: p.weight_kg, date: workoutDate(new Date(p.recorded_at)), at: p.recorded_at }));
  for (const w of workouts)
    for (const e of w.exercises)
      if (competitionFamily(catalog[e.exercise_id]) === lift)
        for (const s of e.sets.filter(successful))
          events.push({
            at: eventTime(w, s),
            date: w.workout_date,
            record: s.weight_kg!,
          });
  return events;
}
export function records(workouts: Workout[], catalog: Catalog, entries: PrEntry[], lift: LiftFamily) {
  return replay(prEvents(workouts, catalog, entries, lift));
}
export function manualEntry(
  entries: PrEntry[],
  workouts: Workout[],
  lift: LiftFamily,
  kg: number,
  at: string,
  id: string,
): PrEntry {
  const date = workoutDate(new Date(at));
  const previous = entries
    .filter((p) => p.lift === lift && workoutDate(new Date(p.recorded_at)) === date)
    .sort((a, b) => Date.parse(b.recorded_at) - Date.parse(a.recorded_at))[0];
  const reuse =
    previous &&
    !workouts.some((w) =>
      checked(w).some((s) => {
        const time = Date.parse(eventTime(w, s));
        return time > Date.parse(previous.recorded_at) && time <= Date.parse(at);
      }),
    );
  return {
    id: reuse ? previous.id : id,
    lift,
    weight_kg: Math.min(999, Math.max(0, kg)),
    recorded_at: at,
    entry_date: date,
  };
}
export function brokenPR(move: Move, prior: Workout[], catalog: Catalog, entries: PrEntry[], current: Workout) {
  const exercise = catalog[move.exercise_id];
  if (!exercise?.main_lift_family) return false;
  const lift = competitionFamily(exercise);
  const past: PrEvent[] = lift ? prEvents(prior, catalog, entries, lift) :
    prior.flatMap(w => w.exercises.filter(e => e.exercise_id === exercise.id)
      .flatMap(e => e.sets.filter(successful).map(s => ({ at: eventTime(w, s), record: s.weight_kg! }))));
  // One timeline with every stance of this lift. Ties follow the tick, then the order on the page.
  const now = current.exercises
    .filter(e => e.exercise_id === exercise.id || (lift && competitionFamily(catalog[e.exercise_id]) === lift))
    .flatMap(e => e.sets.filter(successful).map(s => ({ at: eventTime(current, s), ticked: Date.parse(s.completed_at!),
      record: s.weight_kg!, own: e.exercise_id === exercise.id })))
    .sort((a, b) => a.ticked - b.ticked);
  const events = [...past.map(e => ({ ...e, past: true })), ...now.map(e => ({ ...e, past: false, manual: undefined }))]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let best = 0, established = false;
  for (const event of events) {
    if (event.manual !== undefined) {
      best = event.manual;
      established = best > 0;
      continue;
    }
    // This workout alone does not establish a record to beat.
    if (!event.past && 'own' in event && event.own && established && event.record! > best) return true;
    best = Math.max(best, event.record!);
    established ||= event.past;
  }
  return false;
}
/** The one place that decides which exercises count towards PRs and e1RM. */
export function competitionFamily(e?: Exercise) {
  if (!e) return null;
  const stance = e.competition_stance;
  return resolveCompetitionLiftFamily(
    {
      mainLiftFamily: e.main_lift_family,
      isCompetitionLift: e.is_competition_lift,
      competitionStance:
        stance === 'low_bar' || stance === 'high_bar' || stance === 'conventional' || stance === 'sumo'
          ? stance
          : null,
    },
    null,
  );
}
export function estimates(workouts: Workout[], catalog: Catalog) {
  const points: LiftPoints = { squat: [], bench: [], deadlift: [] };
  const candidates: { date: string; at: string; family: LiftFamily; value: number }[] = [];
  for (const w of workouts)
    for (const move of w.exercises) {
      const e = catalog[move.exercise_id];
      if (!e) continue;
      const family = competitionFamily(e);
      if (!family) continue;
      for (const s of move.sets.filter(successful)) {
        const value = estimate({ family, weight: s.weight_kg!, reps: s.reps!, rpe: s.rpe, failed: false });
        if (value) candidates.push({ date: w.workout_date, at: s.completed_at!, family, value });
      }
    }
  for (const { date, family, value } of candidates.sort(
    (a, b) => a.date.localeCompare(b.date) || Date.parse(a.at) - Date.parse(b.at),
  )) {
    const best = rolling(points, date)[family];
    if (best && value > best * (1 + E1RM_POLICY.softJump)) continue;
    const last = points[family].at(-1);
    if (last?.[0] === date) last[1] = Math.max(Number(last[1]), value);
    else points[family].push([date, value]);
  }
  return points;
}
