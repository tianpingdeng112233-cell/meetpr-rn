import { isFailureSet } from '@/domain/plan/failure-reps';
import type { PlanSet } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { POUNDS_PER_KG } from '@/domain/measurement';
import { decodePrescription, hasCoachWeight } from '@/domain/plan/prescription';
import { calculateE1RM, rtsIntensity } from './calculator';
import { isE1RMEligible } from './policy';
import { E1RM_MATH, E1RM_POLICY } from './constants';
import type { E1RMHistoryPoint, LiftFamily } from './types';

export type SuggestedWeightRange = { low: number; high: number };
export type RangeInput = {
  family: LiftFamily | null;
  /** Day rows and history are scoped to the same competition family. */
  dayLogIds?: ReadonlySet<string>;
  daySets: readonly { exerciseOrder: number; warmup: boolean; log: SetLog }[];
  history: readonly E1RMHistoryPoint[];
  registeredKg: number | null;
  now: Date;
  unit: 'kg' | 'lb';
};

function eligible(family: LiftFamily, weight: number, reps: number, rpe: number): boolean {
  return Number.isFinite(weight) && weight > 0 && Number.isInteger(reps) && reps >= 1 &&
    rpe >= 7 && isE1RMEligible({ family, reps, rpe });
}

function lastEstimate({ daySets }: RangeInput, family: LiftFamily) {
  const ordered = [...daySets].sort((a, b) => b.exerciseOrder - a.exerciseOrder || b.log.set_index - a.log.set_index);
  for (const { log, warmup } of ordered) {
    if (warmup || log.is_warmup || !log.completed || log.failed || log.assumed || log.filled_by) continue;
    const weight = Number(log.weight_kg);
    const rpe = Number(log.coach_rpe ?? log.rpe);
    if (eligible(family, weight, log.reps, rpe)) return calculateE1RM(weight, log.reps, rpe);
  }
  return null;
}

function recentEstimate({ history, daySets, dayLogIds, now }: RangeInput, family: LiftFamily) {
  // A pending edit may hide the server ID behind its local alias.
  const excluded = new Set(dayLogIds);
  for (const { log } of daySets) excluded.add(log.id);
  const end = now.getTime();
  const start = end - E1RM_POLICY.rollingWindowDays * E1RM_MATH.millisecondsPerDay;
  let best = 0;
  for (const point of history) {
    const time = point.computedAt.getTime();
    if (point.confidence !== 'normal' || excluded.has(point.setLogId) || !(time >= start && time <= end)) continue;
    const rpe = point.sourceCoachRPE ?? point.sourceRPE;
    if (rpe != null && eligible(family, point.sourceWeightKg, point.sourceReps, rpe) &&
      Number.isFinite(point.e1RMKg) && point.e1RMKg > best) best = point.e1RMKg;
  }
  return best || null;
}

/** Display units only. Never use a range as a logged load. */
export function suggestedWeightRange(input: RangeInput) {
  // Select once for all prescriptions in this family, including repeated exercises.
  const { family, unit } = input;
  const estimate = family ? lastEstimate(input, family) ?? recentEstimate(input, family) ?? input.registeredKg : null;
  return (set: PlanSet, kind?: 'extra' | 'added' | 'warmup'): SuggestedWeightRange | null =>
    kind || !estimate || !Number.isFinite(estimate) ? null : prescriptionRange(set, estimate, unit);
}

export function rangeIntensities(set: PlanSet) {
  if (isFailureSet(set) || set.set_type === 'warmup' || set.set_type === 'amrap' ||
    set.ref_row_key || set.top_set_drop_kg != null || set.target_weight != null) return null;
  const prescription = decodePrescription(set);
  const { intensity, reps, repsMax = reps, loadMode } = prescription;
  if (hasCoachWeight(prescription) || (loadMode && loadMode !== 'rpe' && loadMode !== 'rpe_range') ||
    (intensity?.kind !== 'rpe' && intensity?.kind !== 'rpeRange')) return null;
  const minRpe = intensity.kind === 'rpeRange' ? intensity.low : intensity.value;
  const maxRpe = intensity.kind === 'rpeRange' ? intensity.high : intensity.value;
  if (repsMax < reps || minRpe < E1RM_MATH.rtsMinimumRPE || maxRpe < minRpe) return null;
  const lowPct = rtsIntensity(repsMax, minRpe);
  const highPct = rtsIntensity(reps, maxRpe);
  return lowPct && highPct ? { lowPct, highPct } : null;
}

function prescriptionRange(set: PlanSet, estimate: number, unit: RangeInput['unit']): SuggestedWeightRange | null {
  const intensities = rangeIntensities(set);
  if (!intensities) return null;
  const { lowPct, highPct } = intensities;

  const step = unit === 'lb' ? 5 : E1RM_MATH.suggestionIncrementKg;
  const base = estimate * (unit === 'lb' ? POUNDS_PER_KG : 1);
  const round = (load: number) => Math.round(load / step + E1RM_MATH.floorCorrection) * step;
  const high = round(base * highPct * 1.025);
  const low = Math.min(round(base * lowPct * 0.975), high - step);
  return low > 0 ? { low, high } : null;
}
