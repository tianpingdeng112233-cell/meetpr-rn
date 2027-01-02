import { recordedReps } from '@/domain/plan/failure-reps';
import type { Workout } from '../self-train/engine';
import type { SetLog } from '@/api/domains/sets';
import { dateText } from '@/features/onboarding/model';
export const CSV_HEADER = 'date,exercise,exercise_en,set_index,weight_kg,reps,rpe,completed,failed,adhoc';
export function csvField(value: string): string {
  return /[,"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
export function csvFileName(now = new Date()): string {
  return `meetpr-training-log-${dateText(now).replaceAll('-', '')}.csv`;
}
export function trainingLogCSV(logs: readonly SetLog[], names: ReadonlyMap<string, { name: string; name_en: string | null }>, workouts: readonly Workout[] = []): string {
  const rows = [...logs].sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at)).map((log) => {
    const exercise = names.get(log.exercise_id);
    return [dateText(new Date(log.logged_at)), exercise?.name ?? log.exercise_id, exercise?.name_en ?? '', String(log.set_index), log.weight_kg ?? '', String(recordedReps(!!log.to_failure && !log.is_warmup, log.reps) ?? ''), log.rpe ?? '', String(log.completed), String(log.failed), String(log.adhoc)].map(csvField).join(',');
  });
  for (const workout of workouts) {
    if (workout.coached) continue;
    for (const exercise of workout.exercises) {
      const name = names.get(exercise.exercise_id);
      exercise.sets.filter(set => set.completed_at).forEach((set, i) => {
        rows.push([workout.workout_date, name?.name ?? exercise.exercise_id, name?.name_en ?? '', i + 1,
          set.weight_kg ?? '', set.reps, set.rpe ?? '', true, set.reps === 0, true].map(value => csvField(String(value))).join(','));
      });
    }
  }
  return [CSV_HEADER, ...rows].join('\n');
}
