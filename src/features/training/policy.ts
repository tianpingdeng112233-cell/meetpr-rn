import { isFailureSet } from '@/domain/plan/failure-reps';
import { defaultRestPreference, type RestTimerPreference } from '@/features/settings/rest-timer';
import { plateBreakdown, breakdownText } from '@/design/plate-visual';
import { decodePrescription } from '@/domain/plan/prescription';
import { gymDayToday, localDateText } from '@/domain/plan/workout-date-policy';
import { t } from '@/i18n';
import type { PlanExercise, PlanSet } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { suggestedWeightKg } from '@/domain/e1rm';

import { RIR_KEYS, TRAINING_LIMITS } from './constants';
import type { WeightSuggestion, WorkoutSetDraft } from './model';

export { localDateText };

const DAY_MS = 86_400_000;

export const gymDayText = gymDayToday;

export function parseLocalDate(dateText: string): Date {
  const [year, month, day] = dateText.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(dateText: string, amount: number): string {
  const date = parseLocalDate(dateText);
  date.setDate(date.getDate() + amount);
  return localDateText(date);
}

export function historyRangeStart(dateText: string): string {
  return addDays(dateText, -TRAINING_LIMITS.historyWindowDays);
}

export function daysBetween(start: string, end: string): number {
  const startDate = parseLocalDate(start);
  const endDate = parseLocalDate(end);
  return Math.round((endDate.getTime() - startDate.getTime()) / DAY_MS);
}

/** The exercise library classification is supplied by the caller; never use is_main_lift. */
export function resolveRestSeconds({ prescribed, preference = defaultRestPreference, accessory }: {
  prescribed?: number | null; preference?: RestTimerPreference; accessory: boolean;
}): number {
  const seconds = prescribed ?? (accessory ? preference.accessory : preference.main);
  return Math.max(0, Math.min(TRAINING_LIMITS.restMaximumSeconds, Number.isFinite(seconds) ? seconds : 180));
}

export function prescribedRestSeconds(exercise: PlanExercise | null, setId: string | null): number | null {
  const checked = exercise?.sets.find((set) => set.id === setId);
  if (checked) return checked.rest_seconds;
  // Before any result in this exercise, retain the existing manual timer preset.
  return exercise?.sets
    .slice()
    .sort((a, b) => a.set_number - b.set_number)
    .find((set) => set.rest_seconds !== null)?.rest_seconds ?? null;
}

export function currentRestExercise(blocks: readonly {
  exercise: PlanExercise; collapsed: boolean; node: 'complete' | 'current' | 'pending';
}[]): PlanExercise | null {
  return (blocks.find(block => !block.collapsed) ?? blocks.find(block => block.node === 'current') ?? blocks.at(-1))?.exercise ?? null;
}

export function rirCopy(rpe: number): string {
  const snapped = Math.max(5, Math.min(10, Math.round(rpe * 2) / 2));
  if (snapped === 10) return t('student.setEntryRpe.copy011');
  return t(RIR_KEYS[snapped as keyof typeof RIR_KEYS]);
}

export function normalizeDecimalInput(value: string): string {
  return value.replace(',', '.').trim();
}

export function parseFiniteDecimal(value: string): number | null {
  if (!normalizeDecimalInput(value)) return null;
  const parsed = Number(normalizeDecimalInput(value));
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function plateLoadout(totalWeightKg: number, collarOn: boolean): {
  perSideKg: number;
  detail: string;
} {
  const total = Math.round(Math.max(20, Math.min(500, totalWeightKg)) * 4) / 4;
  const perSideKg = Math.max(0, (total - 20) / 2 - (collarOn ? 2.5 : 0));
  const plates = plateBreakdown(totalWeightKg, collarOn);
  const detail = plates.length === 0
    ? t(collarOn ? 'student.setEntryPlateLoadout.copy001' : 'student.setEntryPlateLoadout.copy003')
    : breakdownText(plates) + (collarOn ? t('student.setEntryPlateLoadout.copy002') : '');
  return { perSideKg, detail };
}

export function planSetPrescription(planSet: PlanSet): {
  weightKg: number | null;
  reps: number;
  rpe: number | null;
} {
  const prescription = decodePrescription(planSet);
  return { weightKg: prescription.weightKg ?? null, reps: prescription.reps, rpe: prescription.loadMode !== 'weight_range' && prescription.loadMode !== 'bodyweight' && prescription.intensity?.kind === 'rpe' ? prescription.intensity.value : null };
}

function recentCompleted(
  logs: readonly SetLog[],
  exerciseId: string,
): SetLog | undefined {
  return [...logs]
    .filter(
      (log) =>
        log.exercise_id === exerciseId && log.completed && !log.failed && !log.assumed,
    )
    .sort((a, b) => b.logged_at.localeCompare(a.logged_at))[0];
}

export function selectWeightSuggestion({
  planSet,
  exercise,
  priorDrafts,
  sameDayLogs,
  historyLogs,
  e1RMKg,
}: {
  planSet: PlanSet;
  exercise: PlanExercise;
  priorDrafts: readonly WorkoutSetDraft[];
  sameDayLogs: readonly SetLog[];
  historyLogs: readonly SetLog[];
  e1RMKg: number | null;
}): WeightSuggestion {
  const prescription = planSetPrescription(planSet);
  if (
    isFailureSet(planSet) || prescription.weightKg !== null ||
    prescription.rpe === null ||
    !Number.isFinite(prescription.rpe)
  ) {
    return null;
  }

  if (exercise.is_main_lift) {
    const matchingPrior = [...priorDrafts]
      .reverse()
      .find((draft) => {
        const prior = planSetPrescription(draft.planSet);
        return (
          draft.exercise.id === exercise.id &&
          draft.status === 'complete' &&
          !draft.sourceLog?.assumed &&
          prior.reps === prescription.reps &&
          prior.rpe === prescription.rpe &&
          (parseFiniteDecimal(draft.weightText) ?? 0) > 0
        );
      });
    if (matchingPrior) {
      return {
        weightKg: parseFiniteDecimal(matchingPrior.weightText) as number,
        label: t('student.progression.suggestionPrevious'),
      };
    }
    if (e1RMKg !== null) {
      const weight = suggestedWeightKg(
        e1RMKg,
        prescription.reps,
        prescription.rpe,
      );
      if (weight !== null) {
        return {
          weightKg: weight,
          label: t('student.progression.suggestionE1RM', [formatWeight(e1RMKg)]),
        };
      }
    }
    return null;
  }

  const prior =
    recentCompleted(sameDayLogs, exercise.exercise_id) ??
    recentCompleted(historyLogs, exercise.exercise_id);
  return prior
    ? { weightKg: Number(prior.weight_kg), label: t('student.progression.suggestionLast') }
    : null;
}
