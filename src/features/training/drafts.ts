import { failureAt, isFailureSet, orderedPlanSets, recordedReps } from '@/domain/plan/failure-reps';
import type { PlanDay, PlanExercise, PlanSet } from '@/api/domains/plans';
import type { SetLog, SetLogUpsertRequest } from '@/api/domains/sets';

import type { WorkoutSetDraft } from './model';
import { accessoryLogRequest, type AccessoryRow } from './accessory-quick-log';
import type { SetLogInput } from './set-log-input';
import { decodePrescription } from '@/domain/plan/prescription';
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { planSetPrescription } from './policy';

export function synthesizeDrafts(
  planDay: PlanDay,
  logs: readonly SetLog[],
): WorkoutSetDraft[] {
  const prescribed: WorkoutSetDraft[] = [...planDay.exercises]
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((exercise, exerciseOrdinal) =>
      orderedPlanSets(exercise.sets)
        .map((planSet, setIndex) => {
          const latest = logs.filter(
            (candidate) =>
              candidate.plan_exercise_id === exercise.id &&
              candidate.set_index === setIndex,
          ).sort((a, b) => Number(a.assumed && !a.filled_by) - Number(b.assumed && !b.filled_by) || new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime())[0];
          // The plan can refresh before the logs. An old edit cannot reopen a system fill.
          // A later clear on the completion day, including an offline one, is a real edit.
          const clearedAfterFill = planSet.filled_by && latest && planDay.completed_at &&
            Date.parse(latest.logged_at) > Date.parse(planDay.completed_at) &&
            latest.logged_date === (planDay.actual_completion_date ?? gymDayToday(new Date(planDay.completed_at)));
          let log: SetLog | undefined = latest;
          if (planSet.filled_by && latest && !latest.completed && !latest.failed && !latest.filled_by && !clearedAfterFill) {
            // Mark all done used the athlete's edits. Silent completion used the prescription.
            log = planSet.filled_by === 'hold'
              ? { ...latest, completed: true, assumed: true, filled_by: 'hold' }
              : undefined;
          }
          const prescription = planSetPrescription(planSet);
          return {
            stableSetId: planSet.id,
            exercise,
            planSet,
            exerciseOrdinal,
            setIndex,
            status: log?.failed
              ? 'failed'
              : (log ? log.completed || Boolean(log.filled_by) : Boolean(planSet.filled_by))
                ? 'complete'
                : 'pending',
            // Preserve saved precision: checking an exercise writes these values back.
            weightText:
              log
                ? log.weight_kg == null ? '' : String(Number(log.weight_kg))
                : prescription.weightKg === null
                  ? ''
                  : String(prescription.weightKg),
            repsText: isFailureSet(planSet) ? String(recordedReps(true, log?.reps ?? 0) ?? '') : String(log?.reps ?? prescription.reps),
            effortKind: log?.actual_rir != null || (log?.rpe == null && decodePrescription(planSet).intensity?.kind === 'rir') ? 'rir' : 'rpe',
            rpeText:
              log?.actual_rir != null ? String(log.actual_rir) : log?.rpe != null
                ? String(Number(log.rpe))
                : log || prescription.rpe === null
                  ? ''
                  : String(prescription.rpe),
            sourceLog: log ?? null,
          } satisfies WorkoutSetDraft;
        }),
    );
  return prescribed.concat(planDay.exercises.flatMap((exercise, exerciseOrdinal) => {
    const indices = [...new Set(logs.filter(log => log.plan_exercise_id === exercise.id && log.set_index >= exercise.sets.length).map(log => log.set_index))].sort((a, b) => a - b);
    return indices.map(index => {
      const source = logs.filter(log => log.plan_exercise_id === exercise.id && log.set_index === index)
        .sort((a, b) => Number(a.assumed && !a.filled_by) - Number(b.assumed && !b.filled_by) || Date.parse(b.logged_at) - Date.parse(a.logged_at))[0];
      return unprescribedDraft(exercise, index, source.is_warmup ? 'warmup' : 'extra', exerciseOrdinal, source);
    });
  }));
}

/** Synthetic set metadata only adapts the existing editor; it is never sent as a prescription. */
function unprescribedDraft(exercise: PlanExercise, setIndex: number, kind: 'extra' | 'added' | 'warmup', exerciseOrdinal: number, sourceLog: SetLog | null = null): WorkoutSetDraft {
  const stableSetId = `${kind}:${exercise.id}:${setIndex}`;
  const planSet: PlanSet = { id: stableSetId, plan_exercise_id: exercise.id, set_number: setIndex + 1,
    target_reps: 0, target_reps_max: null, intensity_mode: 'weight', target_value: '0',
    set_type: kind === 'extra' && failureAt(exercise.sets, setIndex, false, sourceLog?.to_failure) ? 'failed' : 'working', rest_seconds: null, coach_note: null, created_at: '' };
  return { stableSetId, kind, exercise, planSet, exerciseOrdinal, setIndex, sourceLog,
    status: sourceLog?.failed ? 'failed' : sourceLog?.completed ? 'complete' : 'pending',
    weightText: sourceLog?.weight_kg != null ? String(Number(sourceLog.weight_kg)) : '',
    repsText: sourceLog ? String(recordedReps(isFailureSet(planSet), sourceLog.reps) ?? '') : '', effortKind: sourceLog?.actual_rir != null ? 'rir' : 'rpe', rpeText: sourceLog?.actual_rir != null ? String(sourceLog.actual_rir) : sourceLog?.rpe == null ? '' : String(Number(sourceLog.rpe)) };
}

export function addExtraDraft(exercise: PlanExercise, drafts: readonly WorkoutSetDraft[]): WorkoutSetDraft | null {
  const rows = drafts.filter(row => row.exercise.id === exercise.id);
  if (rows.filter(row => row.kind === 'extra').length >= 10) return null;
  const index = Math.max(exercise.sets.length - 1, ...rows.map(row => row.setIndex)) + 1;
  const lastLog = rows.filter(row => row.kind !== 'warmup' && row.sourceLog && !row.sourceLog.assumed && isDraftTerminal(row))
    .sort((a, b) => Date.parse(b.sourceLog!.logged_at) - Date.parse(a.sourceLog!.logged_at) || b.setIndex - a.setIndex)[0];
  const lastPrescription = rows.filter(row => !row.kind).sort((a, b) => b.setIndex - a.setIndex)[0];
  const previous = lastLog ?? lastPrescription;
  const extra = unprescribedDraft(exercise, index, 'extra', rows[0]?.exerciseOrdinal ?? exercise.sort_order);
  return { ...extra,
    weightText: previous?.weightText ?? '', repsText: isFailureSet(extra.planSet) ? '' : previous?.repsText ?? '' };
}

/** Shares the post-prescription index space with extra sets (backend 068). */
export function addWarmupDraft(exercise: PlanExercise, drafts: readonly WorkoutSetDraft[]): WorkoutSetDraft | null {
  if (exercise.id.startsWith('added:')) return null;
  const rows = drafts.filter(row => row.exercise.id === exercise.id);
  const warmups = rows.filter(row => row.kind === 'warmup').sort((a, b) => a.setIndex - b.setIndex);
  if (warmups.length >= 5) return null;
  const previous = warmups.at(-1);
  const first = rows.find(row => !row.kind);
  return { ...unprescribedDraft(exercise, Math.max(exercise.sets.length - 1, ...rows.map(row => row.setIndex)) + 1, 'warmup', rows[0]?.exerciseOrdinal ?? exercise.sort_order),
    weightText: previous?.weightText ?? '', repsText: previous?.repsText ?? first?.repsText ?? '', effortKind: previous?.effortKind ?? first?.effortKind ?? 'rpe' };
}

// Only drafts are upgraded. Queued network requests keep the exact original reps.
export function restoreExtraDraft(row: WorkoutSetDraft, day?: PlanDay | null): WorkoutSetDraft {
  if (row.kind !== 'extra') return row;
  const exercise = day?.exercises.find(item => item.id === row.exercise.id);
  if (!exercise) return row;
  const toFailure = failureAt(exercise.sets, row.setIndex);
  // Reps copied from an ordinary set were never entered for a set to failure.
  const copied = toFailure && !isFailureSet(row.planSet) && !row.sourceLog;
  return { ...row, exercise, planSet: { ...row.planSet, set_type: toFailure ? 'failed' : 'working' },
    repsText: copied || (toFailure && recordedReps(true, Number(row.repsText)) == null) ? '' : row.repsText };
}

export function mergeLiveDrafts(
  synthesized: readonly WorkoutSetDraft[],
  live: readonly WorkoutSetDraft[],
): WorkoutSetDraft[] {
  const existing = new Map(live.map((draft) => [draft.stableSetId, draft]));
  return synthesized.map((draft) => existing.get(draft.stableSetId) ?? draft);
}

export function isDraftTerminal(draft: WorkoutSetDraft): boolean {
  return draft.status === 'complete' || draft.status === 'failed';
}

export function studentAddedDrafts(dayId: string, logs: readonly SetLog[]): WorkoutSetDraft[] {
  const relevant = logs.filter(log => log.adhoc && log.plan_day_id === dayId);
  return [...new Set(relevant.map(log => log.exercise_id))].flatMap((exerciseId, ordinal) => {
    const exercise = studentExercise(dayId, exerciseId, ordinal);
    const rows = relevant.filter(log => log.exercise_id === exerciseId).sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at));
    const date = rows[0].logged_date;
    return [...new Set(rows.map(log => log.set_index))].sort((a, b) => a - b).map(index => ({
      ...unprescribedDraft(exercise, index, 'added', ordinal, rows.filter(log => log.set_index === index).at(-1)), loggedDate: date,
    }));
  });
}

function studentExercise(dayId: string, exerciseId: string, ordinal: number): PlanExercise {
  return { id: `added:${dayId}:${exerciseId}`, plan_day_id: dayId, exercise_id: exerciseId, is_main_lift: false, sort_order: ordinal, notes: null, sets: [] };
}

export function addStudentExercises(day: PlanDay, exerciseIds: readonly string[], drafts: readonly WorkoutSetDraft[]): WorkoutSetDraft[] | null {
  const existing = new Set(drafts.filter(row => row.kind === 'added' && row.exercise.plan_day_id === day.id)
    .map(row => row.exercise.exercise_id));
  const blocked = new Set([...existing, ...day.exercises.map(exercise => exercise.exercise_id)]);
  if (!exerciseIds.length) return null;
  const batch: WorkoutSetDraft[] = [];
  for (const id of exerciseIds) {
    if (!id || blocked.has(id)) return null;
    blocked.add(id);
    const ordinal = existing.size + batch.length;
    batch.push(unprescribedDraft(studentExercise(day.id, id, ordinal), 0, 'added', ordinal));
  }
  return batch;
}

export function addStudentSet(exercise: PlanExercise, drafts: readonly WorkoutSetDraft[]): WorkoutSetDraft | null {
  const rows = drafts.filter(draft => draft.kind === 'added' && draft.exercise.id === exercise.id);
  if (rows.length >= 10) return null;
  return { ...unprescribedDraft(exercise, Math.max(-1, ...rows.map(row => row.setIndex)) + 1, 'added', exercise.sort_order),
    loggedDate: rows.find(row => row.loggedDate)?.loggedDate };
}


export function studentAddedLogRequest(draft: WorkoutSetDraft, row: AccessoryRow, input: SetLogInput, action: 'complete' | 'cancel', today: string): SetLogUpsertRequest {
  const { plan_exercise_id: _planExerciseId, ...fields } = accessoryLogRequest(row, input, { planExerciseId: draft.exercise.id, action }) as Extract<SetLogUpsertRequest, { plan_exercise_id: string }>;
  return { ...fields, exercise_id: draft.exercise.exercise_id, plan_day_id: draft.exercise.plan_day_id, logged_date: draft.loggedDate ?? today };
}
