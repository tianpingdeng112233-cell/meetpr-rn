import type { PlanDay, SetLog } from '@/api/domains';

export function practiceCounts(logs: readonly SetLog[], days: readonly PlanDay[] = []) {
  const owners = new Map(days.flatMap(day => day.exercises.map(exercise => [exercise.id, day.id] as const)));
  const visits = new Map<string, Set<string>>();
  for (const log of logs) {
    if (log.is_warmup || log.assumed || log.filled_by || !(log.completed || log.failed)) continue;
    const id = log.plan_day_id ?? owners.get(log.plan_exercise_id ?? '') ??
      (log.plan_week_number && log.plan_day_number
        ? [log.logged_date, log.plan_week_number, log.plan_day_number].join(':') : log.logged_date);
    if (!visits.has(log.exercise_id)) visits.set(log.exercise_id, new Set());
    visits.get(log.exercise_id)!.add(id);
  }
  return Object.fromEntries([...visits].map(([id, visited]) => [id, visited.size]));
}
