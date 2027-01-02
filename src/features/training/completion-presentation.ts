import { repsLabel } from '@/domain/plan/failure-reps';
import type { PlanDay } from '@/api/domains/plans';
import { decodePrescription } from '@/domain/plan/prescription';
import { chineseWeekday } from '@/features/history/summary-model';
import { getLocale, t } from '@/i18n';
import { needsSetResult } from './exercise-progress';
import { isDraftTerminal } from './drafts';
import type { WorkoutSetDraft } from './model';
import { parseFiniteDecimal, parseLocalDate } from './policy';

export type CompletionReference = { weightKg: number; reps: number };
type Input = {
  planDay: PlanDay;
  drafts: readonly WorkoutSetDraft[];
  weekCode: string;
  coachName: string | null;
  references: ReadonlyMap<string, CompletionReference>;
  previousVolumeChangePercent: number | null;
  // RN's normalized PlanDay has neither scheduledDate nor catalog names.
  date: string;
  exerciseNames: ReadonlyMap<string, string>;
};

function resolved(draft: WorkoutSetDraft) {
  const prescribed = decodePrescription(draft.planSet);
  // Saved actuals take priority, including deliberately empty weight and RPE.
  const actual = draft.sourceLog;
  return {
    weight: actual ? parseFiniteDecimal(actual.weight_kg ?? '') : parseFiniteDecimal(draft.weightText) ?? prescribed.weightKg ?? null,
    failure: !!prescribed.failure,
    reps: actual?.reps ?? parseFiniteDecimal(draft.repsText) ?? (prescribed.failure ? 0 : prescribed.reps ?? prescribed.repsMax ?? 0),
    rpe: actual ? parseFiniteDecimal(actual.rpe ?? '') : parseFiniteDecimal(draft.rpeText),
  };
}
function average(values: (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null);
  return present.length ? present.reduce((sum, value) => sum + value, 0) / present.length : null;
}
const oneDecimal = (value: number) => (Math.round((value + Number.EPSILON) * 10) / 10).toFixed(1);

export function workoutCompletionPresentation({ planDay, drafts: allDrafts, references, exerciseNames, weekCode, coachName, date, previousVolumeChangePercent }: Input) {
  const drafts = allDrafts.filter(draft => draft.kind !== 'warmup' && !draft.sourceLog?.is_warmup);
  const completed = drafts.filter(isDraftTerminal);
  const remaining = planDay.completion_source === 'backfill' ? 0 : drafts.filter(needsSetResult).length;
  const failedCount = completed.filter(draft => draft.status === 'failed').length;
  const mainId = planDay.exercises[0]?.id;
  const mainSets = completed.filter((draft) => draft.exercise.id === mainId);
  const pairs = mainSets.flatMap((draft) => {
    const target = decodePrescription(draft.planSet).intensity;
    const actual = resolved(draft).rpe;
    return !draft.kind && target?.kind === 'rpe' && actual != null && draft.effortKind !== 'rir'
      ? [{ actual, target: target.value }]
      : [];
  });
  const mainRPE =
    average(pairs.map((pair) => pair.actual)) ?? average(mainSets.map((draft) => resolved(draft).rpe));
  const plannedRPE = average(pairs.map((pair) => pair.target));
  const averageRPE = average(completed.map(draft => resolved(draft).rpe));
  const totalReps = completed.reduce((sum, draft) => sum + resolved(draft).reps, 0);
  const mainRPEText = mainRPE === null ? '—' : Number.isInteger(mainRPE) ? String(mainRPE) : oneDecimal(mainRPE);
  const planComparisonText = t(mainRPE === null || plannedRPE === null
    ? 'student.workoutCompletionPresentation.copy009'
    : Math.abs(mainRPE - plannedRPE) <= 0.5
      ? 'student.workoutCompletionPresentation.copy010'
      : mainRPE > plannedRPE ? 'student.workoutCompletionPresentation.copy011' : 'student.workoutCompletionPresentation.copy012');
  const compact = (value: number) => new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 }).format(value);
  const exercises = planDay.exercises.map(exercise => {
    const sets = completed.filter(draft => draft.exercise.id === exercise.id);
    const actuals = sets.map(resolved);
    const best = actuals.filter(value => !value.failure || value.reps > 0).reduce<ReturnType<typeof resolved> | null>((best, value) =>
      !best || (value.weight ?? -1) > (best.weight ?? -1) || (value.weight === best.weight && value.reps > best.reps) ? value : best, null) ?? actuals[0];
    const baseline = references.get(exercise.exercise_id);
    const failedSetCount = sets.filter(draft => draft.status === 'failed').length;
    return {
      id: exercise.id,
      name: exerciseNames.get(exercise.exercise_id) ?? t('student.todayWorkoutView.copy011'),
      bestSetText: best ? `${best.weight == null ? '—' : compact(best.weight)}kg × ${repsLabel(best.failure, best.reps)} @${best.rpe === null ? '—' : compact(best.rpe)}` : '—',
      isPersonalRecord: Boolean(baseline && sets.some(draft => {
        if (draft.sourceLog ? draft.sourceLog.filled_by : draft.planSet.filled_by) return false;
        const actual = resolved(draft);
        return actual.reps > 0 && actual.weight != null && (actual.weight > baseline.weightKg || (actual.weight === baseline.weightKg && actual.reps > baseline.reps));
      })),
      completedSetCount: sets.length, failedSetCount,
      statusText: failedSetCount ? t('student.workoutCompletionPresentation.copy001', [sets.length, failedSetCount]) : t('student.workoutCompletionPresentation.copy002', [sets.length]),
    };
  });
  const recordNames = exercises.filter(exercise => exercise.isPersonalRecord).map(exercise => exercise.name);
  const dayToken = /D(\d+)$/.exec(weekCode)?.[1];
  const coach = coachName?.trim();
  const scheduledDate = parseLocalDate(date);
  return {
    weekCode,
    weekDayLabel: dayToken ? t('student.workoutCompletionPresentation.copy014', [Number(dayToken)]) : t('student.workoutCompletionPresentation.copy013'),
    coachReceiptText: coach ? t('student.workoutCompletionPresentation.copy016', [coach]) : t('student.workoutCompletionPresentation.copy015'),
    dateSubtitle: `${scheduledDate.getMonth() + 1}/${scheduledDate.getDate()} · ${chineseWeekday(date)} · ${weekCode}`,
    volumeComparisonText: previousVolumeChangePercent === null ? t('student.workoutCompletionPresentation.copy008') : t('student.workoutCompletionPresentation.copy007', [previousVolumeChangePercent >= 0 ? '+' : '', previousVolumeChangePercent]),
    metaText: t('student.workoutCompletionPresentation.copy003', [totalReps, mainRPEText, planComparisonText]),
    exercises,
    hasPersonalRecord: recordNames.length > 0,
    personalRecordText: recordNames.length ? t('student.workoutCompletionPresentation.copy004', [recordNames.join(getLocale() !== 'en' ? '、' : ', ')]) : '',
    completedSuccessfulSets: completed.filter(draft => !draft.kind && draft.status === 'complete').length,
    totalPlannedSets: drafts.filter(draft => !draft.kind).length,
    setCompletionLabel: failedCount ? t('student.workoutCompletionPresentation.copy005', [failedCount])
      : remaining ? t('training.finish.left', [remaining]) : t('student.workoutCompletionPresentation.copy006'),
    totalReps, mainRPEText, planComparisonText,
    totalVolumeText: new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(completed.reduce((sum, draft) => { const value = resolved(draft); return sum + (value.weight ?? 0) * value.reps; }, 0)),
    exerciseCount: planDay.exercises.length,
    completedSetCount: completed.length,
    averageRPEText: averageRPE === null ? '—' : oneDecimal(averageRPE),
  };
}

export type WorkoutCompletionPresentation = ReturnType<typeof workoutCompletionPresentation>;
