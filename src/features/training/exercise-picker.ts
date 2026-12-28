import type { PlanDay, SetLog } from '@/api/domains';

export function practiceCounts(logs: readonly SetLog[], days: readonly PlanDay[] = []) {
  const dayIds = new Set(days.map(day => day.id));
  const owners = new Map(days.flatMap(day => day.exercises.map(exercise => [exercise.id, day.id] as const)));
  const visits = new Map<string, Set<string>>();
  for (const log of logs) {
    if (log.is_warmup || log.assumed || log.filled_by || !(log.completed || log.failed)) continue;
    const knownDay = owners.get(log.plan_exercise_id ?? '') ??
      (log.plan_day_id && dayIds.has(log.plan_day_id) ? log.plan_day_id : undefined);
    const id = log.plan_session_id ?? knownDay ??
      (log.plan_week_number != null && log.plan_day_number != null
        ? [log.logged_date, log.plan_week_number, log.plan_day_number].join(':') : log.plan_day_id ?? log.logged_date);
    if (!visits.has(log.exercise_id)) visits.set(log.exercise_id, new Set());
    visits.get(log.exercise_id)!.add(id);
  }
  return Object.fromEntries([...visits].map(([id, visited]) => [id, visited.size]));
}
