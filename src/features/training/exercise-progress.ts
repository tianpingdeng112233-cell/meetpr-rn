import type { PlanExercise } from '@/api/domains/plans';
import { isDraftTerminal } from './drafts';
import type { WorkoutSetDraft } from './model';

export type ExerciseProgressGroup = { exercise: PlanExercise; drafts: readonly WorkoutSetDraft[] };

/** Shared by the hero, exercise partition and set segments, including assumed results. */
export function needsSetResult(draft: WorkoutSetDraft): boolean {
  return !draft.kind && (!isDraftTerminal(draft) || Boolean(draft.sourceLog?.assumed && !draft.sourceLog.filled_by));
}

export function partitionExerciseProgress(groups: readonly ExerciseProgressGroup[]) {
  const ordered = [...groups].sort((a, b) => a.exercise.sort_order - b.exercise.sort_order);
  const completed = ordered.filter(group => group.drafts.length > 0 && !group.drafts.some(needsSetResult));
  const unfinished = ordered.filter(group => !completed.includes(group));
  const active = unfinished.find(group => group.drafts.some(needsSetResult)) ?? null;
  return { completed, active, remaining: unfinished.filter(group => group !== active) };
}

export type SetProgressSegment = 'complete' | 'failed' | 'current' | 'upcoming';
export function setProgressSegments(drafts: readonly WorkoutSetDraft[]): SetProgressSegment[] {
  const prescribed = drafts.filter(draft => !draft.kind);
  const current = prescribed.findIndex(needsSetResult);
  return prescribed.map((draft, index) => needsSetResult(draft)
    ? index === current ? 'current' : 'upcoming'
    : draft.status === 'failed' ? 'failed' : 'complete');
}

export type SetProgress = { done: number; total: number };

export function setProgress(drafts: readonly WorkoutSetDraft[]): SetProgress {
  const segments = setProgressSegments(drafts);
  return { done: segments.filter(segment => segment === 'complete' || segment === 'failed').length, total: segments.length };
}

// Leading edge of the opaque-base overlay. Move it completely off either cap at the extremes.
export const fadeWidth = 36;
export function progressEdge(width: number, done: number, total: number) {
  if (!total || !done) return -fadeWidth;
  return done >= total ? width : width * done / total - fadeWidth / 2;
}

// A whole-exercise check can turn green while its prescribed sets are still saving.
export function exerciseBarRatio({ done, total }: SetProgress, checked: boolean, editable: boolean) {
  if (checked && (!editable || !total)) return 1;
  return total ? done / total : 0;
}
