import { isFailureSet, orderedPlanSets } from '@/domain/plan/failure-reps';
import { suggestedWeightRange, type RangeInput, type SuggestedWeightRange } from '@/domain/e1rm/suggested-weight-range';
import { calculateE1RM, classifyE1RMAnomaly, isE1RMPointEligible, type E1RMHistoryPoint, type LiftFamily } from '@/domain/e1rm';
import { prefillTopSetDrop, usesLiveWeight, type ReferenceDisplay } from './suggestion-gating';
import { withAccessoryWeightHistory, type AccessoryWeightHistory } from './accessory-history-weight';
import type { CompletionBody, PlanDay, PlanExercise } from '@/api/domains/plans';
import { effortFields, emptyEffortKind, type EffortKind } from './actual-effort';
import type { SetLog, SetLogUpsertRequest } from '@/api/domains/sets';
import { decodePrescription, hasCoachWeight } from '@/domain/plan/prescription';
import { needsSetResult } from './exercise-progress';
import { synthesizeDrafts, studentAddedDrafts } from './drafts';
import type { SetSyncSnapshot } from './set-sync/queue';
import type { WorkoutSetDraft } from './model';

export type AllDayWeightSuggestion = {
  plan_set_id: string; weight_kg: string; source_set_log_id: string; source_logged_date: string;
};
export type AllDayExercise = {
  exercise: PlanExercise; rows: WorkoutSetDraft[]; collapsed: boolean; repeatName: boolean;
  node: 'complete' | 'current' | 'pending'; lastSet: WorkoutSetDraft | null;
};
type RangeDisplay = {
  ranges?: ReadonlyMap<string, SuggestedWeightRange>;
  pendingRanges?: ReadonlySet<string>;
  waitingForRanges?: boolean;
};
export type AllDaySheet = RangeDisplay & { exercises: AllDayExercise[] };

const orderedSets = (exercise: PlanExercise) => orderedPlanSets(exercise.sets);

export const prescribedWarmups = (days: readonly PlanDay[]) => days.flatMap(day => day.exercises.flatMap(exercise =>
  orderedSets(exercise).flatMap((set, index) => set.set_type === 'warmup' ? [`${exercise.id}:${index}`] : [])));

// Keep aliases even when an offline edit replaces the server ID or a deletion hides the row.
export function rangeLogSnapshot(days: readonly PlanDay[], server: readonly SetLog[], sync: SetSyncSnapshot, warmups: ReadonlySet<string>) {
  const slots = new Map<string, string>();
  for (const day of days) {
    for (const exercise of day.exercises) {
      orderedSets(exercise).forEach((set, index) => slots.set(`${exercise.id}:${index}`, set.id));
    }
  }
  const aliases = new Map<string, string>();
  const latest = new Map<string, SetLog>();
  const recent = new Set<string>();
  const remember = (log: SetLog, stableSetId?: string) => {
    // Keep the slot identity even when a previous day's prescription is no longer in the plan.
    const key = log.plan_exercise_id ? `${log.plan_exercise_id}:${log.set_index}`
      : log.adhoc && log.plan_day_id ? `added:added:${log.plan_day_id}:${log.exercise_id}:${log.set_index}`
        : stableSetId ?? log.id;
    aliases.set(log.id, key);
    const local = log.plan_exercise_id ? slots.get(key) ?? `extra:${key}` : key;
    aliases.set(`local:${local}`, key);
    if (stableSetId) aliases.set(`local:${stableSetId}`, key);
    return key;
  };
  for (const log of server) {
    const key = remember(log);
    const previous = latest.get(key);
    if (!previous || Date.parse(log.logged_at) >= Date.parse(previous.logged_at)) latest.set(key, log);
  }
  // Receipts bridge stale GETs. Unsent edits win in queue order, including a delete after an add.
  for (const entry of [...Object.values(sync.confirmed), ...sync.pending]) {
    if (entry.remove && entry.awaitingCorrection) continue;
    const { stableSetId, log } = entry;
    const key = remember(log, stableSetId);
    const previous = latest.get(key);
    if (sync.confirmed[stableSetId] === entry && previous && Date.parse(previous.logged_at) > Date.parse(log.logged_at)) continue;
    if (entry.remove) {
      latest.delete(key);
      recent.delete(key);
      continue;
    }
    recent.add(key);
    latest.set(key, log.coach_rpe === undefined && previous?.coach_rpe != null
      ? { ...log, coach_rpe: previous.coach_rpe } : log);
  }
  return { aliases, latest, recent, warmups };
}

export function indexRangeHistory(
  points: readonly E1RMHistoryPoint[], { aliases, latest, recent, warmups }: ReturnType<typeof rangeLogSnapshot>,
  familyFor: (id: string) => LiftFamily | null,
) {
  const byFamily = new Map<LiftFamily, E1RMHistoryPoint[]>();
  const newest = new Map<string, E1RMHistoryPoint>();
  for (const point of points) {
    const key = aliases.get(point.setLogId) ?? point.setLogId;
    const previous = newest.get(key);
    if (!previous || point.computedAt >= previous.computedAt) newest.set(key, point);
  }
  const add = (family: LiftFamily, point: E1RMHistoryPoint) => {
    const history = byFamily.get(family);
    if (history) history.push(point);
    else byFamily.set(family, [point]);
  };
  // The stored verdict covers the stored numbers only; a corrected set is judged like a new one.
  // The replaced value no longer counts itself, but still vouches for its correction.
  const unproven: [LiftFamily, E1RMHistoryPoint][] = [];
  const replaced: [LiftFamily, E1RMHistoryPoint][] = [];
  const measured = (key: string, log: SetLog) => {
    if (!log.completed || log.failed || log.is_warmup || warmups.has(key)) return null;
    const sourceWeightKg = Number(log.weight_kg);
    const sourceRPE = log.rpe == null ? null : Number(log.rpe);
    const sourceCoachRPE = log.coach_rpe == null ? null : Number(log.coach_rpe);
    const rpe = sourceCoachRPE ?? sourceRPE;
    const e1RMKg = rpe == null ? null : calculateE1RM(sourceWeightKg, log.reps, rpe);
    return e1RMKg == null ? null : { setLogId: log.id, sourceWeightKg, sourceReps: log.reps, sourceRPE, sourceCoachRPE, e1RMKg };
  };
  for (const [key, point] of newest) {
    const log = latest.get(key);
    // A known alias without a live row was deleted. Unmatched history keeps its stored estimate.
    if (!log && aliases.has(point.setLogId)) continue;
    const family = familyFor(log?.exercise_id ?? point.exerciseId);
    if (!family) continue;
    const current = log && measured(key, log);
    if (!log) add(family, point);
    else if (current && Math.abs(current.e1RMKg - point.e1RMKg) > 1e-6) {
      unproven.push([family, { ...point, ...current, confidence: 'normal' }]);
      replaced.push([family, point]);
    } else if (current) add(family, { ...point, ...current });
  }
  // A set counts as soon as it is queued, before its stored point can be read back.
  for (const key of recent) {
    if (newest.has(key)) continue;
    const log = latest.get(key)!;
    const family = log.exercise_id ? familyFor(log.exercise_id) : null;
    const current = measured(key, log);
    if (family && current) unproven.push([family, { id: log.id, studentId: log.student_id, exerciseId: log.exercise_id!,
      computedAt: new Date(log.logged_at), confidence: 'normal', origin: 'logged', ...current }]);
  }
  // Same trust rule as the recorder.
  unproven.sort(([, a], [, b]) => a.computedAt.getTime() - b.computedAt.getTime());
  for (const [family, point] of unproven) {
    if (!isE1RMPointEligible(point, family)) continue;
    const baseline = [...(byFamily.get(family) ?? []), ...replaced.filter(([item]) => item === family).map(([, item]) => item)];
    const best = Math.max(0, ...baseline.filter(item => item.origin === 'logged' &&
      item.confidence === 'normal' && isE1RMPointEligible(item, family)).map(item => item.e1RMKg));
    if (classifyE1RMAnomaly(point.e1RMKg, best || null) === 'normal') add(family, point);
  }
  return byFamily;
}

/** Keep display-only values outside the drafts shared by logging, video and completion. */
export function allDayWeightRanges(
  day: PlanDay, drafts: readonly WorkoutSetDraft[], serverLogs: readonly SetLog[],
  input: Pick<RangeInput, 'unit' | 'now'> & {
    historyByFamily: ReadonlyMap<LiftFamily, readonly E1RMHistoryPoint[]>;
    familyFor: (id: string) => LiftFamily | null;
    registeredKg: (family: LiftFamily) => number | null;
  },
) {
  const ranges = new Map<string, SuggestedWeightRange>();
  const exerciseIds = new Set(day.exercises.map(ex => ex.id));
  const calibrations = new Map<string, string>();
  const dayLogIds = new Set(drafts.map(row => `local:${row.stableSetId}`));
  for (const log of serverLogs) {
    if (log.plan_day_id !== day.id && !exerciseIds.has(log.plan_exercise_id ?? '')) continue;
    dayLogIds.add(log.id);
    if (log.coach_rpe != null && !log.assumed) calibrations.set(`${log.plan_exercise_id ?? log.exercise_id}:${log.set_index}`, log.coach_rpe);
  }
  const families = new Set(day.exercises.map(ex => input.familyFor(ex.exercise_id)));
  for (const family of families) {
    if (!family) continue;
    const rows = drafts.filter(row => input.familyFor(row.exercise.exercise_id) === family);
    const daySets = rows.flatMap(row => {
      const log = row.sourceLog;
      if (!log) return [];
      if (row.planSet.filled_by) {
        dayLogIds.add(log.id);
        return [];
      }
      // Optimistic writes contain student fields only. Keep the coach's calibration for calculations.
      const coach = calibrations.get(`${log.plan_exercise_id ?? log.exercise_id}:${log.set_index}`);
      return [{
        exerciseOrder: row.kind === 'added' ? Number.MAX_SAFE_INTEGER : row.exercise.sort_order,
        warmup: row.kind === 'warmup' || row.planSet.set_type === 'warmup',
        log: coach && log.coach_rpe === undefined ? { ...log, coach_rpe: coach } : log,
      }];
    });
    const history = input.historyByFamily.get(family) ?? [];
    const suggest = suggestedWeightRange({
      family, daySets, dayLogIds, history, registeredKg: input.registeredKg(family),
      unit: input.unit, now: input.now,
    });
    for (const row of rows) {
      if (!needsSetResult(row) || row.sourceLog?.is_warmup) continue;
      const range = suggest(row.planSet, row.kind);
      if (range) ranges.set(row.stableSetId, range);
    }
  }
  return ranges;
}

export const incompleteWarmup = (row: WorkoutSetDraft) =>
  row.kind === 'warmup' && (!row.weightText.trim() || (!row.sourceLog && !(Number(row.repsText) > 0)));

// A copied weight is a default, not a logged rep or a tap on the extra circle.
export function emptyFailureExtra(row: WorkoutSetDraft) {
  return row.kind === 'extra' && isFailureSet(row.planSet) && row.status === 'pending' &&
    !row.repsText.trim() && !row.rpeText.trim() && !(row.weightText.trim() && row.weightEdited);
}

export const isUnrecordedExtra = (row: WorkoutSetDraft) => row.kind === 'extra' && row.status === 'pending' &&
  !emptyFailureExtra(row) && Boolean(row.weightText.trim() || row.repsText.trim() || row.rpeText.trim());

export function buildAllDaySheet(planDay: PlanDay, logs: readonly SetLog[], suggestions: readonly AllDayWeightSuggestion[],
  options: ReferenceDisplay & RangeDisplay & { accessoryHistory?: AccessoryWeightHistory; effortPreferences?: Readonly<Record<string, EffortKind>>; drafts?: readonly WorkoutSetDraft[]; exerciseChecks?: Readonly<Record<string, boolean>>; expandedExerciseId?: string | null } = {}): AllDaySheet {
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
    const targetOnly = prescription.loadMode === 'weight_range' || prescription.loadMode === 'bodyweight' ||
      (effort?.kind === 'rpeRange' && (options.ranges?.has(row.stableSetId) || options.pendingRanges?.has(row.stableSetId)));
    const suggestion = !isFailureSet(row.planSet) && !hasCoachWeight(prescription) && (effort?.kind === 'rpe' || effort?.kind === 'rpeRange')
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
  return { ranges: options.ranges, pendingRanges: options.pendingRanges, waitingForRanges: options.waitingForRanges, exercises: exercises.map((exercise, index) => {
    const exerciseRows = rows.filter(row => row.exercise.id === exercise.id).sort((a, b) => Number(b.kind === 'warmup') - Number(a.kind === 'warmup') || a.setIndex - b.setIndex);
    const prescribed = exerciseRows.filter(row => !row.kind);
    const allDone = prescribed.length > 0 && !prescribed.some(needsSetResult);
    // The sets decide. A positive check is only a preview while a whole exercise is being saved. A negative one
    // counts while an added set waits to be recorded, and can no longer keep 4/4 exercises unfinished.
    const checked = options.exerciseChecks?.[exercise.id];
    const complete = planDay.completed_at
      ? planDay.completion_source === 'backfill' || (prescribed.length ? allDone : exerciseRows.every(row => row.status !== 'pending'))
      : checked === true || (allDone && !(checked === false && exerciseRows.some(isUnrecordedExtra)));
    const node = complete ? 'complete' : hasCurrent ? 'pending' : 'current';
    if (!complete) hasCurrent = true;
    return { exercise, rows: exerciseRows, collapsed: exercise.id !== expandedId,
      repeatName: index > 0 && exercises[index - 1].exercise_id === exercise.exercise_id, node, lastSet: exerciseRows.filter(row => row.kind !== 'warmup' && !emptyFailureExtra(row)).at(-1) ?? null };
  }) };
}


export function allDayLogRequest(row: WorkoutSetDraft): SetLogUpsertRequest {
  // A recorded legacy single looks blank. Editing another field must preserve its stored value.
  const keepSingle = isFailureSet(row.planSet) && !row.repsEdited && !row.repsText && row.sourceLog?.reps === 1 &&
    (row.sourceLog.completed || row.sourceLog.failed);
  const fields = { ...(row.kind === 'warmup' ? { is_warmup: true } : {}), set_index: row.setIndex, weight_kg: row.weightText.trim() ? String(Number(row.weightText)) : null,
    reps: keepSingle ? 1 : Number(row.repsText), ...effortFields(row.effortKind ?? 'rpe', row.rpeText), completed: true, failed: false };
  return row.kind === 'added'
    ? { ...fields, exercise_id: row.exercise.exercise_id, plan_day_id: row.exercise.plan_day_id, logged_date: row.loggedDate ?? row.sourceLog?.logged_date ?? '' }
    : { ...fields, plan_exercise_id: row.exercise.id };
}

/** An exercise check saves its rows. A day hold only needs ordinary writes for optional sets. */
export function completionWrites(sheet: AllDaySheet | WorkoutSetDraft[], exerciseId?: string) {
  const rows = Array.isArray(sheet) ? sheet : sheet.exercises.flatMap(block => block.rows);
  return rows.filter(row => !exerciseId || row.exercise.id === exerciseId)
    .filter(row => !incompleteWarmup(row) && !emptyFailureExtra(row))
    .filter(row => !(row.kind && !row.sourceLog && !row.weightText.trim() && !row.repsText.trim() && !row.rpeText.trim()))
    .filter(row => exerciseId || (row.kind && !row.sourceLog?.completed && !row.sourceLog?.failed))
    .map(row => ({ row, request: allDayLogRequest(row) }));
}

/** Explicit pending edits and suggested loads need the value shown on the phone. */
export function holdCompletionBody(rows: readonly WorkoutSetDraft[]): CompletionBody {
  const fill = rows.flatMap(row => {
    if (row.kind || row.sourceLog?.completed || row.sourceLog?.failed) return [];
    const suggested = !row.sourceLog && row.weightText && decodePrescription(row.planSet).weightKg == null;
    if (!isFailureSet(row.planSet) && !suggested && !row.sourceLog && !row.weightEdited) return [];
    const { weight_kg, reps, rpe } = allDayLogRequest(row);
    return [{ plan_exercise_id: row.exercise.id, set_index: row.setIndex, weight_kg, reps,
      ...(rpe != null ? { rpe } : {}) }];
  });
  return { fill_remaining: true, ...(fill.length ? { fill } : {}) };
}

export function nextUnfinishedExercise(blocks: readonly AllDayExercise[], id: string, completedDay = false): string | null {
  const index = blocks.findIndex(block => block.exercise.id === id);
  if (index < 0) return null;
  const unfinished = (block: AllDayExercise) => completedDay ? block.rows.some(needsSetResult) : block.node !== 'complete';
  return (blocks.slice(index + 1).find(unfinished) ?? blocks.slice(0, index).find(unfinished))?.exercise.id ?? null;
}
