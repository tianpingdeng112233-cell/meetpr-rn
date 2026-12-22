import type { LiftFamily } from './types';
export type PercentageAnchor = 'registered_1rm' | 'e1rm' | 'top_set';
export type PctAnchorReason =
  | 'unsupportedExercise'
  | 'missingRegisteredOneRM'
  | 'topSetNotCompleted';
export type PctAnchorResolution = {
  resolvedKg: number | null;
  source: PercentageAnchor | 'fallbackToRegisteredOneRM' | 'unresolved';
  anchorKg?: number;
  reason?: PctAnchorReason;
};
export type PctAnchorInput = {
  percentage: number;
  anchor: PercentageAnchor;
  family: LiftFamily | null;
  registeredOneRMKg: number | null;
  currentE1RMKg: number | null;
  exerciseId: string;
  sortOrder: number;
  planExerciseId?: string;
  setNumber?: number;
  reference?: { rowKey: string; setNumber: number; actualKg: number | null };
  sameDaySets: readonly {
    rowKey?: string | null;
    exerciseId: string;
    sortOrder: number;
    planExerciseId?: string;
    setNumber?: number;
    referencesTopSet?: boolean;
    weightKg: number | null;
    reps: number;
    completed: boolean;
    failed: boolean;
  }[];
};
type TopSetInput = Pick<
  PctAnchorInput,
  'exerciseId' | 'sortOrder' | 'planExerciseId' | 'setNumber' | 'sameDaySets' | 'reference'
>;

function topSetWeight(input: TopSetInput): number | null {
  const ref = input.reference;
  if (ref) {
    const local = input.sameDaySets.filter(set => set.rowKey === ref.rowKey);
    const target = local.find(set => set.setNumber === ref.setNumber);
    const kg = !local.length ? ref.actualKg
      : target?.completed && !target.failed && target.reps >= 1 ? target.weightKg : null;
    return kg != null && Number.isFinite(kg) && kg > 0 ? kg : null;
  }
  // Choose the prescription scope before checking results. An unchecked local
  // top set must never borrow a weight from an earlier exercise.
  const local = input.sameDaySets.filter(
    (set) =>
      input.planExerciseId != null &&
      set.planExerciseId === input.planExerciseId &&
      input.setNumber != null &&
      set.setNumber != null &&
      set.setNumber < input.setNumber &&
      !set.referencesTopSet,
  );
  const candidates = local.length
    ? local
    : input.sameDaySets.filter(
        (set) => set.exerciseId === input.exerciseId && set.sortOrder < input.sortOrder,
      );
  let max = 0;
  for (const set of candidates) {
    if (set.completed && !set.failed && set.reps >= 1 && set.weightKg != null && set.weightKg > max)
      max = set.weightKg;
  }
  return max || null;
}

export function resolvePctAnchor(input: PctAnchorInput): PctAnchorResolution {
  const unresolved = (reason: PctAnchorReason): PctAnchorResolution => ({
    resolvedKg: null,
    source: 'unresolved',
    reason,
  });
  if (!input.family && !(input.anchor === 'top_set' && input.reference))
    return unresolved('unsupportedExercise');
  let anchorKg: number | null = null;
  let source: PctAnchorResolution['source'] = input.anchor;
  if (input.anchor === 'top_set') {
    anchorKg = topSetWeight(input);
    if (anchorKg == null) return unresolved('topSetNotCompleted');
  } else if (input.anchor === 'e1rm' && (input.currentE1RMKg ?? 0) > 0) {
    anchorKg = input.currentE1RMKg;
  } else {
    if ((input.registeredOneRMKg ?? 0) <= 0)
      return unresolved('missingRegisteredOneRM');
    anchorKg = input.registeredOneRMKg;
    if (input.anchor === 'e1rm') source = 'fallbackToRegisteredOneRM';
  }
  const rounded =
    Math.floor((anchorKg! * input.percentage) / 100 / 2.5 + 1e-6) * 2.5;
  return {
    resolvedKg: Number.isFinite(rounded) && rounded > 0 ? rounded : null,
    source,
    anchorKg: anchorKg!,
  };
}

export function resolveTopSetDrop(input: TopSetInput, dropKg: number) {
  const anchorKg = topSetWeight(input);
  if (anchorKg == null || !Number.isFinite(dropKg) || anchorKg <= dropKg) return null;
  // Keep the recorded decimal precision without exposing binary subtraction noise.
  const precision = Math.max(1, String(anchorKg).split('.')[1]?.length ?? 0);
  return { anchorKg, resolvedKg: Number((anchorKg - dropKg).toFixed(precision)) };
}
