import type { PlanDay } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { decodePrescription, type Prescription } from '@/domain/plan/prescription';
import type { WorkoutSetDraft } from './model';

export type AccessoryWeightHistory = {
  weights: ReadonlyMap<string, ReadonlyMap<number, SetLog>>;
  isAccessory: (exerciseId: string) => boolean;
};

/** Select the latest session per exercise before matching slots. A missing
 * slot must stay empty even when a previous session has a matching weight. */
export function indexAccessoryWeights(day: PlanDay, logs: readonly SetLog[], studentId: string, throughDate: string) {
  const current = new Set(day.exercises.map(exercise => exercise.id));
  const wanted = new Set(day.exercises.map(exercise => exercise.exercise_id));
  const latest = new Map<string, SetLog>();
  const eligible: SetLog[] = [];
  for (const log of logs) {
    if (!wanted.has(log.exercise_id) || log.student_id !== studentId || current.has(log.plan_exercise_id ?? '') ||
      log.plan_day_id === day.id || log.logged_date > throughDate ||
      !log.completed || log.failed || log.assumed || log.is_warmup) continue;
    eligible.push(log);
    const last = latest.get(log.exercise_id);
    if (!last || (log.logged_date.localeCompare(last.logged_date) || log.logged_at.localeCompare(last.logged_at)) > 0) {
      latest.set(log.exercise_id, log);
    }
  }
  const weights = new Map<string, Map<number, SetLog>>();
  for (const log of eligible) {
    const session = latest.get(log.exercise_id)!;
    if (log.logged_date !== session.logged_date || log.plan_day_id !== session.plan_day_id ||
      log.plan_exercise_id !== session.plan_exercise_id) continue;
    let rows = weights.get(log.exercise_id);
    if (!rows) { rows = new Map(); weights.set(log.exercise_id, rows); }
    const previous = rows.get(log.set_index);
    if (!previous || log.logged_at.localeCompare(previous.logged_at) > 0) rows.set(log.set_index, log);
  }
  return weights;
}

function previousAccessoryWeight(row: WorkoutSetDraft, history: AccessoryWeightHistory): number | null {
  const previous = history.weights.get(row.exercise.exercise_id)?.get(row.setIndex);
  if (previous?.weight_kg == null) return null;
  const weight = Number(previous.weight_kg);
  return Number.isFinite(weight) && weight >= 0 ? weight : null;
}

export function allowsHistoricalWeight(prescription: Prescription): boolean {
  return prescription.weightKg == null && prescription.loadMode !== 'bodyweight' &&
    prescription.intensity?.kind !== 'pct' && prescription.intensity?.kind !== 'weightRange';
}

export function withAccessoryWeightHistory(row: WorkoutSetDraft, history: AccessoryWeightHistory | undefined): WorkoutSetDraft {
  if (!history || row.kind || !history.isAccessory(row.exercise.exercise_id)) return row;
  const prescription = decodePrescription(row.planSet);
  if (prescription.loadMode === 'bodyweight' || prescription.intensity?.kind === 'pct' ||
    prescription.intensity?.kind === 'weightRange') return row;
  const previousWeightKg = previousAccessoryWeight(row, history);
  const mayFill = !row.sourceLog && !row.weightEdited && allowsHistoricalWeight(prescription) &&
    (!row.weightText || row.weightPrefilledFromHistory);
  const prefilled = Boolean(mayFill && previousWeightKg != null);
  return { ...row, previousWeightKg, weightPrefilledFromHistory: prefilled,
    weightText: prefilled ? String(previousWeightKg) : row.weightText };
}
