import { prefillTopSetDrop, usesLiveWeight, type ReferenceDisplay } from './suggestion-gating';
import { withAccessoryWeightHistory, type AccessoryWeightHistory } from './accessory-history-weight';
import type { CompletionBody, PlanDay, PlanExercise } from '@/api/domains/plans';
import { effortFields, emptyEffortKind, type EffortKind } from './actual-effort';
import type { SetLog, SetLogUpsertRequest } from '@/api/domains/sets';
import { decodePrescription, hasCoachWeight } from '@/domain/plan/prescription';
import { needsSetResult } from './exercise-progress';
import { synthesizeDrafts, studentAddedDrafts } from './drafts';
import type { WorkoutSetDraft } from './model';

export type AllDayWeightSuggestion = {
  plan_set_id: string; weight_kg: string; source_set_log_id: string; source_logged_date: string;
};
export type AllDayExercise = {
  exercise: PlanExercise; rows: WorkoutSetDraft[]; collapsed: boolean; repeatName: boolean;
  node: 'complete' | 'current' | 'pending'; lastSet: WorkoutSetDraft | null;
};
export type AllDaySheet = { exercises: AllDayExercise[] };

export function buildAllDaySheet(planDay: PlanDay, logs: readonly SetLog[], suggestions: readonly AllDayWeightSuggestion[],
  options: ReferenceDisplay & { accessoryHistory?: AccessoryWeightHistory; effortPreferences?: Readonly<Record<string, EffortKind>>; drafts?: readonly WorkoutSetDraft[]; exerciseChecks?: Readonly<Record<string, boolean>>; expandedExerciseId?: string | null } = {}): AllDaySheet {
  const drafts = options.drafts ?? [...synthesizeDrafts(planDay, logs), ...studentAddedDrafts(planDay.id, logs)];
  const display = {
    plan: options.plan,
    planDays: options.planDays ?? [planDay],
    exerciseName: options.exerciseName,
    unit: options.unit,
  };
  const rows = drafts.map(row => {
    row = usesLiveWeight(row.planSet)
      ? prefillTopSetDrop(row, drafts, display)
      : withAccessoryWeightHistory(row, options.accessoryHistory);
    const kind = row.rpeText ? row.effortKind : row.kind === 'warmup' ? row.effortKind : emptyEffortKind(row.planSet, options.effortPreferences?.[row.exercise.exercise_id]);
    row = { ...row, effortKind: kind, status: row.sourceLog?.assumed && !row.sourceLog.filled_by ? 'pending' : row.status };
    if (row.sourceLog || row.kind) return row;
    const prescription = decodePrescription(row.planSet);
    const effort = prescription.intensity;
    const targetOnly = prescription.loadMode === 'weight_range' || row.planSet.load_mode === 'bodyweight';
    const suggestion = !hasCoachWeight(prescription) && (effort?.kind === 'rpe' || effort?.kind === 'rpeRange')
      ? suggestions.find(item => item.plan_set_id === row.planSet.id) : undefined;
    return { ...row,
      weightText: row.weightText || (prescription.weightRange ? String(prescription.weightRange.low) : suggestion ? String(Number(suggestion.weight_kg)) : ''),
      effortKind: effort?.kind === 'rir' ? 'rir' as const : row.effortKind,
      rpeText: row.rpeText || (targetOnly ? '' : effort?.kind === 'rir' ? String(effort.value) : effort?.kind === 'rpeRange' ? String(effort.low) : ''),
    };
  });
  let hasCurrent = false;
  const exercises = [...planDay.exercises].sort((a, b) => a.sort_order - b.sort_order);
  rows.forEach(row => { if (!exercises.some(exercise => exercise.id === row.exercise.id)) exercises.push(row.exercise); });
  const expandedId = options.expandedExerciseId;
  return { exercises: exercises.map((exercise, index) => {
    const exerciseRows = rows.filter(row => row.exercise.id === exercise.id).sort((a, b) => Number(b.kind === 'warmup') - Number(a.kind === 'warmup') || a.setIndex - b.setIndex);
    const prescribed = exerciseRows.filter(row => !row.kind);
    const complete = Boolean(planDay.completed_at) || (options.exerciseChecks?.[exercise.id] ?? (prescribed.length > 0 && prescribed.every(row => !needsSetResult(row))));
    const node = complete ? 'complete' : hasCurrent ? 'pending' : 'current';
    if (!complete) hasCurrent = true;
    return { exercise, rows: exerciseRows, collapsed: exercise.id !== expandedId,
      repeatName: index > 0 && exercises[index - 1].exercise_id === exercise.exercise_id, node, lastSet: exerciseRows.filter(row => row.kind !== 'warmup').at(-1) ?? null };
  }) };
}


export function allDayLogRequest(row: WorkoutSetDraft): SetLogUpsertRequest {
  const fields = { ...(row.kind === 'warmup' ? { is_warmup: true } : {}), set_index: row.setIndex, weight_kg: row.weightText.trim() ? String(Number(row.weightText)) : null,
    reps: Number(row.repsText), ...effortFields(row.effortKind ?? 'rpe', row.rpeText), completed: true, failed: false };
  return row.kind === 'added'
    ? { ...fields, exercise_id: row.exercise.exercise_id, plan_day_id: row.exercise.plan_day_id, logged_date: row.loggedDate ?? row.sourceLog?.logged_date ?? '' }
    : { ...fields, plan_exercise_id: row.exercise.id };
}

/** An exercise check saves its rows. A day hold only needs ordinary writes for optional sets. */
export function completionWrites(sheet: AllDaySheet, exerciseId?: string) {
  return sheet.exercises.filter(block => !exerciseId || block.exercise.id === exerciseId).flatMap(block =>
    block.rows.filter(row => row.kind !== 'warmup' || Boolean(row.weightText.trim())).filter(row => !(row.kind && !row.sourceLog && !row.weightText.trim() && !row.repsText.trim() && !row.rpeText.trim()))
      .filter(row => exerciseId || (row.kind && !row.sourceLog?.completed && !row.sourceLog?.failed))
      .map(row => ({ row, request: allDayLogRequest(row) })));
}

/** Explicit pending edits and suggested loads need the value shown on the phone. */
export function holdCompletionBody(rows: readonly WorkoutSetDraft[]): CompletionBody {
  const fill = rows.flatMap(row => {
    if (row.kind || row.sourceLog?.completed || row.sourceLog?.failed) return [];
    const suggested = !row.sourceLog && row.weightText && decodePrescription(row.planSet).weightKg == null;
    if (!suggested && !row.sourceLog && !row.weightEdited) return [];
    const { weight_kg, reps, rpe } = allDayLogRequest(row);
    return [{ plan_exercise_id: row.exercise.id, set_index: row.setIndex, weight_kg, reps,
      ...(rpe != null ? { rpe } : {}) }];
  });
  return { fill_remaining: true, ...(fill.length ? { fill } : {}) };
}
