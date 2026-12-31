import type { PlanDay, PlanDetail, PlanSummary } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { gymDayToday, localDateText } from './workout-date-policy';

export function sequenceDays<
  T extends Pick<PlanDay, 'week_number' | 'day_of_week' | 'sort_order' | 'id'>,
>(days: readonly T[]): T[] {
  return [...days].sort(
    (a, b) =>
      a.week_number - b.week_number ||
      a.day_of_week - b.day_of_week ||
      a.sort_order - b.sort_order ||
      a.id.localeCompare(b.id),
  );
}
export function hasDaySkip(plan?: PlanDetail | null) {
  return !!plan && (plan.day_skip_enabled === true || plan.days.some(day => !!day.skip));
}
export function cursorDay(days: readonly PlanDay[], logs: readonly Pick<SetLog, 'plan_day_id' | 'plan_exercise_id' | 'logged_at' | 'filled_by'>[] = [], today?: string): PlanDay | null {
  const dayByExercise = new Map(days.flatMap(day => day.exercises.map(exercise => [exercise.id, day.id] as const)));
  const lastSet = new Map<string, number>();
  for (const log of logs) {
    const id = log.plan_day_id ?? dayByExercise.get(log.plan_exercise_id ?? '');
    if (id && !log.filled_by) lastSet.set(id, Math.max(lastSet.get(id) ?? 0, Date.parse(log.logged_at)));
  }
  return sequenceDays(days).find(day => {
    const last = lastSet.get(day.id);
    return day.skip?.status !== 'approved' && !day.completed_at && (!today || !last || gymDayToday(new Date(last)) >= today);
  }) ?? null;
}
export function dayAfter(
  days: readonly PlanDay[],
  dayId: string,
): PlanDay | null {
  const sorted = sequenceDays(days);
  const index = sorted.findIndex((day) => day.id === dayId);
  return index < 0 ? null : (sorted[index + 1] ?? null);
}
export function currentWeekDays(days: readonly PlanDay[]): PlanDay[] {
  const sorted = sequenceDays(days);
  const week = (cursorDay(sorted) ?? sorted[sorted.length - 1])?.week_number;
  return sorted.filter((day) => day.week_number === week);
}
export type ProgressState = 'done' | 'current' | 'upcoming';
export function progressSegments(
  days: readonly PlanDay[],
  currentId = cursorDay(days)?.id,
) {
  return currentWeekDays(days).map((day) => ({
    day,
    state: (day.completed_at != null
      ? 'done'
      : day.id === currentId
        ? 'current'
        : 'upcoming') as ProgressState,
  }));
}
export function completedToday(
  days: readonly PlanDay[],
  now = new Date(),
): PlanDay | null {
  const today = gymDayToday(now);
  return (
    sequenceDays(days)
      .filter((day) => {
        if (!day.completed_at) return false;
        return (day.actual_completion_date ?? gymDayToday(new Date(day.completed_at))) === today;
      })
      .sort((a, b) => Date.parse(a.completed_at!) - Date.parse(b.completed_at!))
      .pop() ?? null
  );
}
const COMPLETION_UNDO_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function canUndoCompletion(
  days: readonly PlanDay[],
  dayId: string,
  now = new Date(),
): boolean {
  const latest = sequenceDays(days)
    .filter((day) => day.completed_at != null)
    .sort((a, b) => Date.parse(a.completed_at!) - Date.parse(b.completed_at!))
    .pop();
  return latest?.id === dayId &&
    now.getTime() - Date.parse(latest.completed_at!) < COMPLETION_UNDO_WINDOW_MS;
}
export function scheduledDate(
  plan: Pick<PlanSummary, 'start_date' | 'anchor_weekday'>,
  day: Pick<PlanDay, 'week_number' | 'day_of_week'>,
): string {
  const date = new Date(`${plan.start_date}T00:00:00Z`);
  const weekday = date.getUTCDay() || 7;
  const anchorOffset =
    plan.anchor_weekday == null ? 0 : (plan.anchor_weekday - weekday + 7) % 7;
  date.setUTCDate(
    date.getUTCDate() +
      anchorOffset +
      (day.week_number - 1) * 7 +
      day.day_of_week -
      1,
  );
  return date.toISOString().slice(0, 10);
}
export function recommendedDate(
  plan: Pick<PlanSummary, 'start_date' | 'anchor_weekday'>,
  day: Pick<PlanDay, 'week_number' | 'day_of_week'> & Partial<Pick<PlanDay, 'shifted_to_date'>>,
): string {
  return day.shifted_to_date ?? scheduledDate(plan, day);
}
/** Legacy deployment fallback (and publication notices), never the active training selector. */
export function selectCurrentPlan<T extends PlanSummary>(
  plans: readonly T[],
): T | null {
  const timestamp = (value: string | null | undefined) =>
    value ? new Date(value).getTime() : -Infinity;
  return (
    [...plans]
      .filter((plan) => plan.status === 'published')
      .sort(
        (a, b) =>
          timestamp(b.published_at) - timestamp(a.published_at) ||
          0 ||
          timestamp(b.created_at) - timestamp(a.created_at) ||
          b.id.localeCompare(a.id),
      )[0] ?? null
  );
}
export function planLogRange(plan: PlanDetail, now = new Date()) {
  const today = localDateText(now);
  const dates = plan.days.map((day) => recommendedDate(plan, day)).sort();
  const first = plan.days.map((day) => scheduledDate(plan, day)).sort()[0] ?? plan.start_date;
  const published = plan.published_at ? localDateText(new Date(plan.published_at)) : plan.start_date;
  const lower = [first, published, today].sort()[0];
  const upper = [dates.at(-1) ?? plan.end_date, today].sort().at(-1)!;
  const pad = (date: string, offset: number) => {
    const value = new Date(`${date}T00:00:00Z`);
    value.setUTCDate(value.getUTCDate() + offset);
    return value.toISOString().slice(0, 10);
  };
  return {
    from: pad(lower, -1),
    to: pad(upper, 1),
    scope: 'plan' as const,
  };
}
/** A week keeps completed days in sequence; duplicate IDs identify the same day. */
export function weekDayOrdinals(days: readonly PlanDay[]): Map<string, number> {
  const ordinals = new Map<string, number>();
  for (const day of sequenceDays(days)) {
    if (!ordinals.has(day.id)) ordinals.set(day.id, ordinals.size + 1);
  }
  return ordinals;
}
export function dayCode(day: PlanDay, days: readonly PlanDay[]): string {
  const ordinal = weekDayOrdinals(days.filter(candidate => candidate.week_number === day.week_number)).get(day.id);
  return `W${day.week_number}D${ordinal ?? '—'}`;
}
export type WorkoutDayState =
  | { kind: 'current' }
  | { kind: 'completed'; canUndo: boolean };
export function workoutDayState(
  days: readonly PlanDay[],
  selected: PlanDay,
  now = new Date(),
): WorkoutDayState {
  if (selected.completed_at != null)
    return {
      kind: 'completed',
      canUndo: canUndoCompletion(days, selected.id, now),
    };
  return { kind: 'current' };
}


// Without a set this checks whole-day actions such as adding or removing rows.
export function canWriteTrainingDay(
  plan: Pick<PlanDetail, 'status' | 'days'>,
  dayId: string,
  now = new Date(),
  set?: { kind?: string; needsResult: boolean; sourceLog: Pick<SetLog, 'logged_date' | 'filled_by'> | null },
): boolean {
  const day = plan.days.find(candidate => candidate.id === dayId);
  if (plan.status !== 'published' || !day || day.skip?.status === 'approved' || day.completion_source === 'backfill') return false;
  const today = gymDayToday(now);
  if (!day.completed_at || (day.actual_completion_date ?? gymDayToday(new Date(day.completed_at))) === today) return true;
  return !!set && !set.kind && (set.needsResult || (!set.sourceLog?.filled_by && set.sourceLog?.logged_date === today));
}
