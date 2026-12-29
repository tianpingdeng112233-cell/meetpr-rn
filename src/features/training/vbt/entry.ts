import { VBT_ENABLED } from '../constants';
import type { LiftFamily } from '@/domain/e1rm';

type CatalogLift = { exercise_type: string; main_lift_family: LiftFamily | null; equipment: readonly string[] | null };

export function speedLift(exercise?: CatalogLift, enabled = VBT_ENABLED) {
  if (!enabled || !exercise?.main_lift_family) return;
  const variation = ['main_lift_variation', 'variation'].includes(exercise.exercise_type) && exercise.equipment?.includes('barbell');
  if (exercise.exercise_type === 'main_lift' || variation) return exercise.main_lift_family;
}

export function speedEntry(lift: LiftFamily | undefined, measured: boolean,
  clip: { createdAt: number; originalUri?: string }, now = Date.now()) {
  if (!lift) return null;
  if (measured) return 'result';
  return clip.originalUri && new Date(clip.createdAt).toDateString() === new Date(now).toDateString() ? 'measure' : null;
}
