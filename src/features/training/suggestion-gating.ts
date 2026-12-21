import type { PlanExercise, PlanSet } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import type { LiftFamily } from '@/domain/e1rm';
import {
  resolvePctAnchor,
  resolveTopSetDrop,
  type PctAnchorReason,
  type PctAnchorResolution,
} from '@/domain/e1rm/pct-anchor';
import { decodePrescription, hasCoachWeight } from '@/domain/plan/prescription';
import { t } from '@/i18n';
import type { WeightSuggestion, WorkoutSetDraft } from './model';
import { formatWeight, selectWeightSuggestion } from './policy';
export type SuggestionOutcome = {
  suggestion: WeightSuggestion;
  reason: string | null;
  percentage?: PctAnchorResolution;
};
export type SuggestionInput = {
  planSet: PlanSet;
  exercise: PlanExercise;
  priorDrafts: readonly WorkoutSetDraft[];
  sameDayLogs: readonly SetLog[];
  historyLogs: readonly SetLog[];
  e1RMKg: number | null;
  registeredOneRMKg: number | null;
  family: LiftFamily | null;
};
type AnchorInput = Pick<SuggestionInput, 'planSet' | 'exercise' | 'priorDrafts'>;

function anchorContext(input: AnchorInput) {
  return {
    exerciseId: input.exercise.exercise_id,
    sortOrder: input.exercise.sort_order,
    planExerciseId: input.exercise.id,
    setNumber: input.planSet.set_number,
    sameDaySets: input.priorDrafts
      .filter(
        (d) =>
          !d.kind &&
          d.planSet.set_type !== 'warmup' &&
          !d.sourceLog?.is_warmup &&
          d.exercise.plan_day_id === input.exercise.plan_day_id,
      )
      .map((d) => ({
        exerciseId: d.exercise.exercise_id,
        sortOrder: d.exercise.sort_order,
        planExerciseId: d.exercise.id,
        setNumber: d.planSet.set_number,
        referencesTopSet: d.planSet.pct_anchor === 'top_set' || d.planSet.top_set_drop_kg != null,
        weightKg: d.weightText.trim() ? Number(d.weightText) : null,
        reps: Number(d.repsText),
        completed: d.status === 'complete' && !d.sourceLog?.assumed && !d.planSet.filled_by,
        failed: d.status === 'failed',
      })),
  };
}

function dropOutcome(input: AnchorInput, dropKg: number): SuggestionOutcome {
  const drop = resolveTopSetDrop(anchorContext(input), dropKg);
  return drop
    ? {
        suggestion: { weightKg: drop.resolvedKg, label: t('training.allDay.fromTopSet', [drop.anchorKg]) },
        reason: null,
      }
    : { suggestion: null, reason: t('training.allDay.finishTopSet') };
}

export function hasLiveDrop(row: WorkoutSetDraft): boolean {
  return (
    row.planSet.top_set_drop_kg != null &&
    !row.kind &&
    row.status === 'pending' &&
    !row.weightEdited &&
    row.sourceLog?.weight_kg == null
  );
}

// The result circle cycles pending → complete → failed → pending. Remember
// which weight came from the calculation so clearing can resume it safely.
export function cycleDropResult(
  row: WorkoutSetDraft,
  result: { completed: boolean; failed?: boolean },
): WorkoutSetDraft {
  if (row.planSet.top_set_drop_kg == null) return row;
  if (row.status === 'pending' && result.completed)
    return { ...row, originalWeightText: hasLiveDrop(row) ? row.weightText : '' };
  if (
    row.status === 'failed' &&
    !result.completed &&
    !result.failed &&
    !row.weightEdited &&
    row.originalWeightText === row.weightText
  )
    return { ...row, weightText: '' };
  return row;
}

// A reps/effort-only edit must not turn a live suggestion into a saved override.
export function pendingEditWeight(row: WorkoutSetDraft): string {
  return hasLiveDrop(row) ? '' : row.weightText;
}

export function prefillTopSetDrop(
  row: WorkoutSetDraft,
  priorDrafts: readonly WorkoutSetDraft[],
): WorkoutSetDraft {
  const { exercise, planSet } = row;
  if (!hasLiveDrop(row)) return row;
  const { suggestion, reason } = dropOutcome(
    { exercise, planSet, priorDrafts },
    Number(planSet.top_set_drop_kg),
  );
  return {
    ...row,
    weightText: entryPrefill(planSet, null, suggestion),
    dropHint: suggestion?.label ?? reason,
  };
}

export function weightSuggestionOutcome(
  input: SuggestionInput,
): SuggestionOutcome {
  const p = decodePrescription(input.planSet);
  const empty = { suggestion: null, reason: null };
  if (p.topSetDropKg != null) return dropOutcome(input, p.topSetDropKg);
  if (p.loadMode === 'free_weight' || hasCoachWeight(p)) return empty;
  if (p.intensity?.kind === 'pct') {
    const percentage = resolvePctAnchor({
      percentage: p.intensity.value,
      anchor: p.percentageAnchor ?? 'registered_1rm',
      family: input.family,
      registeredOneRMKg: input.registeredOneRMKg,
      currentE1RMKg: input.e1RMKg,
      ...anchorContext(input),
    });
    const reasons: Record<PctAnchorReason, string> = {
      unsupportedExercise: t('student.todayWorkoutTypes.copy008'),
      missingRegisteredOneRM: t('student.todayWorkoutTypes.copy009'),
      topSetNotCompleted: t('student.todayWorkoutTypes.copy010'),
    };
    return {
      percentage,
      reason: percentage.reason ? reasons[percentage.reason] : null,
      suggestion:
        percentage.resolvedKg == null
          ? null
          : {
              weightKg: percentage.resolvedKg,
              label: t(
                percentage.source === 'e1rm'
                  ? 'student.todayWorkoutTypes.copy012'
                  : percentage.source === 'top_set'
                    ? 'student.todayWorkoutTypes.copy013'
                    : 'student.todayWorkoutTypes.copy011',
                [percentage.anchorKg ?? ''],
              ),
              percentage,
            },
    };
  }
  if (p.intensity && p.intensity.kind !== 'rpe') return empty;
  if (p.loadMode && p.loadMode !== 'rpe') return empty;
  if (input.exercise.is_main_lift) {
    if (p.intensity?.kind !== 'rpe')
      return { ...empty, reason: t('student.todayWorkoutTypes.copy002') };
    if (!p.reps)
      return { ...empty, reason: t('student.todayWorkoutTypes.copy003') };
    if (p.reps < 1 || p.reps > 12)
      return { ...empty, reason: t('student.todayWorkoutTypes.copy004') };
    if (p.intensity.value < 6)
      return { ...empty, reason: t('student.todayWorkoutTypes.copy005') };
    if (p.intensity.value > 10)
      return { ...empty, reason: t('student.todayWorkoutTypes.copy006') };
  }
  const suggestion = selectWeightSuggestion(input);
  return {
    suggestion,
    reason: suggestion
      ? null
      : t(
          input.exercise.is_main_lift
            ? 'student.todayWorkoutTypes.copy001'
            : 'student.todayWorkoutTypes.copy007',
        ),
  };
}

/** Percentage and top-set drop calculations can prefill a new set. Existing input wins. */
export function entryPrefill(
  set: PlanSet,
  actualWeight: string | null,
  suggestion: WeightSuggestion,
  isMainLift = false,
): string {
  const p = decodePrescription(set);
  if (!p.loadMode) {
    const floor = isMainLift ? 20 : 0;
    const actual = actualWeight?.trim() ? Number(actualWeight) : undefined;
    return formatWeight(
      Math.max(floor, actual ?? p.weightKg ?? suggestion?.weightKg ?? floor),
    );
  }
  if (actualWeight !== null && actualWeight !== '') return actualWeight;
  if (p.topSetDropKg != null) return suggestion ? String(suggestion.weightKg) : '';
  if (p.loadMode === 'free_weight' || p.loadMode === 'bodyweight') return '';
  if (p.weightKg !== undefined) return formatWeight(p.weightKg);
  if (p.loadMode === 'weight_range') return '';
  return p.intensity?.kind === 'pct' && suggestion
    ? formatWeight(suggestion.weightKg)
    : '';
}
