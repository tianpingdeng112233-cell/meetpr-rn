import { isFailureSet } from '@/domain/plan/failure-reps';
import type { PlanDay, PlanExercise, PlanSet, PlanSummary } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { metricDisplay, POUNDS_PER_KG } from '@/domain/measurement';
import type { LiftFamily } from '@/domain/e1rm';
import {
  resolvePctAnchor,
  resolveTopSetDrop,
  type PctAnchorReason,
  type PctAnchorResolution,
} from '@/domain/e1rm/pct-anchor';
import { decodePrescription, hasCoachWeight, type Prescription } from '@/domain/plan/prescription';
import { recommendedDate } from '@/domain/plan/sequence';
import { t } from '@/i18n';
import { TRAINING_DAYS, TRAINING_DAY_LABELS } from '@/features/onboarding/catalog';
import type { WeightSuggestion, WorkoutSetDraft } from './model';
import { formatWeight, selectWeightSuggestion } from './policy';
import { weekDateLabel } from './week-date-label';
export type SuggestionOutcome = {
  suggestion: WeightSuggestion;
  reason: string | null;
  percentage?: PctAnchorResolution;
};
export type ReferenceDisplay = {
  plan?: Pick<PlanSummary, 'start_date' | 'anchor_weekday'>;
  planDays?: readonly PlanDay[];
  exerciseName?: (id: string) => string | undefined;
  unit?: 'kg' | 'lb';
};
export type SuggestionInput = ReferenceDisplay & {
  planSet: PlanSet;
  exercise: PlanExercise;
  priorDrafts: readonly WorkoutSetDraft[];
  sameDayLogs: readonly SetLog[];
  historyLogs: readonly SetLog[];
  e1RMKg: number | null;
  registeredOneRMKg: number | null;
  family: LiftFamily | null;
};
type AnchorInput = Pick<SuggestionInput, 'planSet' | 'exercise' | 'priorDrafts'> & ReferenceDisplay;

function anchorContext(input: AnchorInput, reference?: Prescription['reference']) {
  return {
    reference,
    exerciseId: input.exercise.exercise_id,
    sortOrder: input.exercise.sort_order,
    planExerciseId: input.exercise.id,
    setNumber: input.planSet.set_number,
    sameDaySets: input.priorDrafts
      .filter(
        (d) =>
          !d.kind &&
          (reference != null || (d.planSet.set_type !== 'warmup' && !d.sourceLog?.is_warmup)) &&
          d.exercise.plan_day_id === input.exercise.plan_day_id,
      )
      .map((d) => ({
        rowKey: d.exercise.row_key,
        exerciseId: d.exercise.exercise_id,
        sortOrder: d.exercise.sort_order,
        planExerciseId: d.exercise.id,
        setNumber: d.planSet.set_number,
        referencesTopSet: d.planSet.pct_anchor === 'top_set' || d.planSet.top_set_drop_kg != null,
        weightKg: d.weightText.trim() ? Number(d.weightText) : null,
        reps: Number(d.repsText),
        completed: d.status === 'complete' && (reference != null || (!d.sourceLog?.assumed && !d.planSet.filled_by)),
        failed: d.status === 'failed',
      })),
  };
}

function referenceName(input: AnchorInput, ref: NonNullable<Prescription['reference']>) {
  const day = input.planDays?.find(day => day.exercises.some(ex => ex.row_key === ref.rowKey));
  const target = day?.exercises.find(ex => ex.row_key === ref.rowKey);
  const set = target?.sets.find(set => set.set_number === ref.setNumber);
  if (!day || !target || !set) return null;
  const ordinal = t('training.reference.set', [ref.setNumber]);
  if (target.id === input.exercise.id) return ordinal;
  const name = input.exerciseName?.(target.exercise_id);
  if (!name) return null;
  const repeated = day.exercises.some(ex => ex.id !== target.id && input.exerciseName?.(ex.exercise_id) === name);
  const count = repeated ? `${target.sets.length}×${isFailureSet(set) ? t('loadTypes.failure') : set.target_reps}` : '';
  let when = '';
  if (day.id !== input.exercise.plan_day_id) {
    const date = input.plan ? recommendedDate(input.plan, day) : day.shifted_to_date;
    const weekday = date ? weekDateLabel(date, true) : TRAINING_DAY_LABELS[TRAINING_DAYS[day.day_of_week - 1]];
    when = `W${day.week_number} ${weekday}`;
  }
  return [when, name, count, target.sets.length > 1 ? ordinal : ''].filter(Boolean).join(' ');
}

function anchorWeight(kg: number, unit: 'kg' | 'lb' = 'kg') {
  return unit === 'lb' ? metricDisplay(String(kg), POUNDS_PER_KG) : String(kg);
}

function referenceOutcome(input: AnchorInput, p: Prescription): SuggestionOutcome {
  if (!p.reference) return { suggestion: null, reason: null };
  const context = anchorContext(input, p.reference);
  const percentage = p.intensity?.kind === 'pct' && p.topSetDropKg == null
    ? resolvePctAnchor({
        ...context,
        anchor: 'top_set',
        percentage: p.intensity.value,
        family: null,
        registeredOneRMKg: null,
        currentE1RMKg: null,
      })
    : undefined;
  const result = p.topSetDropKg != null ? resolveTopSetDrop(context, p.topSetDropKg) : percentage;
  const name = referenceName(input, p.reference);
  if (result?.resolvedKg == null || result.anchorKg == null)
    return { suggestion: null, reason: name ? t('training.reference.finish', [name]) : null, percentage };
  return {
    suggestion: {
      weightKg: result.resolvedKg,
      label: name ? t('training.reference.from', [
        name, anchorWeight(result.anchorKg, input.unit), input.unit ?? 'kg',
      ]) : '',
      percentage,
    },
    reason: null,
    percentage,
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

export function usesLiveWeight(set: PlanSet): boolean {
  if (!set.ref_row_key) return set.top_set_drop_kg != null;
  const p = decodePrescription(set);
  return p.topSetDropKg != null || (p.reference != null && p.intensity?.kind === 'pct' && !hasCoachWeight(p));
}

export function hasLiveWeight(row: WorkoutSetDraft): boolean {
  return (
    usesLiveWeight(row.planSet) &&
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
  if (!usesLiveWeight(row.planSet)) return row;
  if (row.status === 'pending' && result.completed)
    return { ...row, originalWeightText: hasLiveWeight(row) ? row.weightText : '' };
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
  return hasLiveWeight(row) ? '' : row.weightText;
}

export function prefillTopSetDrop(
  row: WorkoutSetDraft,
  priorDrafts: readonly WorkoutSetDraft[],
  display?: ReferenceDisplay,
): WorkoutSetDraft {
  const { exercise, planSet } = row;
  if (!hasLiveWeight(row)) return row;
  const input = { exercise, planSet, priorDrafts, ...display };
  const p = decodePrescription(planSet);
  const { suggestion, reason } = p.reference
    ? referenceOutcome(input, p)
    : dropOutcome(input, Number(planSet.top_set_drop_kg));
  return {
    ...row,
    weightText: entryPrefill(planSet, null, suggestion),
    dropHint: suggestion?.label ?? reason,
  };
}

function percentageLabel(input: SuggestionInput, percentage: PctAnchorResolution) {
  const lift = input.planSet.pct_lift;
  const kg = percentage.anchorKg;
  if (lift && kg != null) {
    const estimated = percentage.source === 'e1rm';
    const value = estimated && input.unit !== 'lb' ? Number(kg.toFixed(1)) : anchorWeight(kg, input.unit);
    return t('training.reference.lift', [
      t(`rpeTable.${lift}`), estimated ? 'e1RM' : '1RM', value, input.unit ?? 'kg',
    ]);
  }
  return t(
    percentage.source === 'e1rm'
      ? 'student.todayWorkoutTypes.copy012'
      : percentage.source === 'top_set'
        ? 'student.todayWorkoutTypes.copy013'
        : 'student.todayWorkoutTypes.copy011',
    [kg ?? ''],
  );
}

export function weightSuggestionOutcome(
  input: SuggestionInput,
): SuggestionOutcome {
  const p = decodePrescription(input.planSet);
  const empty = { suggestion: null, reason: null };
  if (p.reference) return usesLiveWeight(input.planSet) ? referenceOutcome(input, p) : empty;
  if (p.topSetDropKg != null) return dropOutcome(input, p.topSetDropKg);
  if ((p.loadMode === 'free_weight' && !input.planSet.pct_lift) || hasCoachWeight(p)) return empty;
  if (p.intensity?.kind === 'pct') {
    const percentage = resolvePctAnchor({
      percentage: p.intensity.value,
      anchor: p.percentageAnchor ?? 'registered_1rm',
      family: input.planSet.pct_lift ?? input.family,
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
              label: percentageLabel(input, percentage),
              percentage,
            },
    };
  }
  if (p.failure) return empty;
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
  if (p.loadMode === 'bodyweight') return '';
  if (p.weightKg !== undefined) return formatWeight(p.weightKg);
  if (p.loadMode === 'free_weight' && !set.pct_lift) return '';
  if (p.loadMode === 'weight_range') return '';
  return p.intensity?.kind === 'pct' && suggestion
    ? formatWeight(suggestion.weightKg)
    : '';
}
