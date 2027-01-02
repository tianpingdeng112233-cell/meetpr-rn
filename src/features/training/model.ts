import type { PlanDay, PlanExercise, PlanSet } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';

export type TrainingLoadState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'noPlan' }
  | { kind: 'error'; error: unknown }
  | { kind: 'loaded'; planDay: PlanDay; drafts: WorkoutSetDraft[] }
  | {
      kind: 'recording';
      planDay: PlanDay;
      drafts: WorkoutSetDraft[];
      rowIndex: number;
    };

export type DraftStatus = 'pending' | 'complete' | 'failed';

export function setResultStatus(result?: { completed: boolean; failed?: boolean }): DraftStatus {
  return result?.failed ? 'failed' : result?.completed ? 'complete' : 'pending';
}

export function hasNewSetResult(before: DraftStatus, after: DraftStatus) {
  return after !== 'pending' && after !== before;
}

export type WorkoutSetDraft = {
  /** Absent on existing prescription drafts. */
  kind?: 'extra' | 'added' | 'warmup';
  loggedDate?: string;
  stableSetId: string;
  exercise: PlanExercise;
  planSet: PlanSet;
  exerciseOrdinal: number;
  setIndex: number;
  status: DraftStatus;
  weightText: string;
  repsText: string;
  rpeText: string;
  effortKind?: 'rpe' | 'rir';
  sourceLog: SetLog | null;
  /** Local display provenance; absent in older persisted drafts and never sent to the API. */
  dropHint?: string | null;
  previousWeightKg?: number | null;
  weightPrefilledFromHistory?: boolean;
  weightEdited?: boolean;
  repsEdited?: boolean;
  originalWeightText?: string;
};

export type WeightSuggestion = {
  weightKg: number;
  label: string;
  percentage?: import('@/domain/e1rm/pct-anchor').PctAnchorResolution;
} | null;

export type SessionReflection = {
  goal: string;
  achieved: string;
  improve: string;
};

export type SessionReview = {
  completedAt: string;
  reflection: SessionReflection;
};
