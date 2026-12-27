import { calculateE1RM } from '@/domain/e1rm/calculator';
import { E1RM_POLICY } from '@/domain/e1rm/constants';
import type { LiftFamily } from '@/domain/e1rm/types';
import { mondayOf, offsetDate } from '@/domain/plan/week-strip';
import { gymDayToday as workoutDate, localDateText } from '@/domain/plan/workout-date-policy';
import { getLocale, t } from '@/i18n';
import { exerciseCategory } from '../exercise-picker/model';
import { categoryName } from '../exercise-picker/labels';
export { workoutDate };

type NamedExercise = { main_lift_family: string | null; muscle_groups: string[] | null };
export function autoName(exercises: NamedExercise[], n = 1) {
  if (!exercises.length) return t('self.dayName.numbered', [n]);
  const families = [...new Set(exercises.map((e) => e.main_lift_family).filter((f): f is LiftFamily => !!f))];
  if (families.length === 3) return t('self.dayName.sbd');
  const labels = families.map((f) => t(`self.dayName.${f}`));
  if (!labels.length) {
    const tag = exerciseCategory({
      id: '',
      name: '',
      name_en: null,
      main_lift_family: null,
      muscle_groups: exercises[0].muscle_groups,
      exercise_type: 'accessory',
      is_competition_lift: false,
      equipment: null,
      movement_pattern: null,
      competition_stance: null,
      created_by_coach_id: null,
    });
    labels.push(tag ? categoryName(tag) : t('student.added.tag.other'));
  }
  return t('self.dayName.suffix', [labels.join(getLocale() === 'en' ? ' + ' : '')]);
}

type Numbers = { weight_kg: number | null; reps: number | null; is_warmup?: boolean; rpe?: number | null };
export function topSet<T extends Numbers>(sets: T[]) {
  return sets
    .slice()
    .sort((a, b) => (b.weight_kg ?? 0) - (a.weight_kg ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
}
export function setSummary(sets: Numbers[]) {
  const best = topSet(sets);
  if (!best) return t('self.workout.notLogged');
  const same = sets.every((s) => s.weight_kg === best.weight_kg && s.reps === best.reps);
  const text = same
    ? t('self.workout.sameSets', [sets.length, best.reps ?? 0, best.weight_kg ?? 0])
    : t('self.workout.mixedSets', [sets.length, best.weight_kg ?? 0, best.reps ?? 0]);
  return best.weight_kg ? text : text.replace('0 kg', t('self.workout.bodyweight'));
}
export type PrEvent = { at: string; date?: string; record?: number; manual?: number };
export function replay(events: PrEvent[]) {
  const days = new Map<string, number | null>();
  let current: number | null = null;
  for (const e of [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (e.manual === undefined && (!e.record || e.record <= (current ?? 0))) continue;
    current = (e.manual ?? e.record) || null;
    days.set(e.date ?? localDateText(new Date(e.at)), current);
  }
  return { points: Array.from(days), current };
}
export function estimate(s: {
  family: string;
  weight: number;
  reps: number;
  rpe: number | null;
  failed: boolean;
}) {
  const limit =
    s.family === 'deadlift' ? E1RM_POLICY.maximumEligibleDeadliftReps : E1RM_POLICY.maximumEligibleReps;
  return s.failed || s.reps > limit ? null : calculateE1RM(s.weight, s.reps, s.rpe);
}
export type LiftPoints = Record<LiftFamily, (string | number | null)[][]>;
export function rolling(points: LiftPoints, date: string) {
  const from = offsetDate(date, -E1RM_POLICY.rollingWindowDays);
  function peak(f: LiftFamily) {
    let best = 0;
    // Daily points are chronological. Find the end, then scan only the 28-day window.
    const series = points[f];
    let lo = 0,
      hi = series.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (String(series[mid][0]) <= date) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo - 1; i >= 0 && String(series[i][0]) > from; i--)
      best = Math.max(best, Number(series[i][1]));
    return best || null;
  }
  const squat = peak('squat'),
    bench = peak('bench'),
    deadlift = peak('deadlift');
  return {
    date,
    squat,
    bench,
    deadlift,
    total: squat && bench && deadlift ? squat + bench + deadlift : null,
  };
}
export function totals(sets: Numbers[]) {
  let volume = 0,
    reps = 0,
    failed = 0,
    setCount = 0,
    rpe = 0,
    count = 0;
  for (const s of sets) {
    if (s.is_warmup || s.reps === null) continue;
    setCount++;
    reps += s.reps;
    volume += (s.weight_kg ?? 0) * s.reps;
    if (!s.reps) failed++;
    if (s.rpe != null) {
      rpe += s.rpe;
      count++;
    }
  }
  return {
    volume: Math.round(volume * 100) / 100,
    reps,
    failed,
    setCount,
    average: count ? Math.round((rpe / count) * 10) / 10 : null,
  };
}
export function endTime(lastTick: number, finish: number) {
  return finish - lastTick > 1800 ? lastTick : finish;
}
export function minutes({
  start,
  lastTick,
  finish,
  paused,
}: {
  start: number;
  lastTick: number;
  finish: number;
  paused: number;
}) {
  return Math.max(1, Math.round((endTime(lastTick, finish) - start - paused) / 60));
}
export function expired(start: string, lastTick: string | null, now: Date) {
  return (
    workoutDate(new Date(start)) < workoutDate(now) &&
    now.getTime() - Date.parse(lastTick ?? start) >= 4 * 3600000
  );
}
export function weekStreak(dates: string[], today: string) {
  const weeks = new Set(dates.map(mondayOf));
  const monday = mondayOf(today);
  let n = weeks.has(monday) ? 1 : 0;
  for (let day = offsetDate(monday, -7); weeks.has(day); day = offsetDate(day, -7)) n++;
  return n;
}
