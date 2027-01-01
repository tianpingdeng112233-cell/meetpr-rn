import type { PlanSet } from '@/api/domains/plans';
import { t } from '@/i18n';

export function isFailureSet(set?: Pick<PlanSet, 'set_type'> | null) {
  return set?.set_type === 'failed';
}

// Plan responses are immutable. Share the same ordinal order across drafts, summaries and logs.
const orders = new WeakMap<readonly PlanSet[], readonly PlanSet[]>();
export function orderedPlanSets(sets: readonly PlanSet[]) {
  const cached = orders.get(sets);
  if (cached) return cached;
  const ordered = sets.every((set, i) => !i || sets[i - 1].set_number <= set.set_number)
    ? sets : [...sets].sort((a, b) => a.set_number - b.set_number);
  orders.set(sets, ordered);
  orders.set(ordered, ordered);
  return ordered;
}

// Extra rows inherit the last prescription. Added warmups share the index space but never inherit.
export function failureAt(sets: readonly PlanSet[] | undefined, index: number | null, warmup = false, toFailure = false) {
  if (warmup || (index != null && index < 0)) return false;
  if (!sets?.length || index == null) return toFailure;
  const ordered = orderedPlanSets(sets);
  return isFailureSet(ordered[index] ?? ordered.at(-1));
}

// Legacy clients used 1 as a placeholder. Keep the wire log intact, including queued writes.
export function recordedReps(toFailure: boolean, reps: number): number | null {
  return toFailure && (reps === 0 || reps === 1) ? null : reps;
}

export function repsLabel(toFailure: boolean, reps: number) {
  return String(recordedReps(toFailure, reps) ?? t('loadTypes.failure'));
}

export function videoReps(toFailure: boolean, reps: number | null | undefined) {
  if (toFailure && recordedReps(true, reps ?? 0) == null) return { reps: null, missingFailureReps: true };
  return { reps };
}
