import { VBT_ENABLED } from '../constants';
import type { LiftFamily } from '@/domain/e1rm';

type CatalogLift = { exercise_type: string; main_lift_family: LiftFamily | null; equipment: readonly string[] | null };

export function speedLift(exercise?: CatalogLift, enabled = VBT_ENABLED) {
  if (!enabled || !exercise?.main_lift_family) return;
  const variation = ['main_lift_variation', 'variation'].includes(exercise.exercise_type) && exercise.equipment?.includes('barbell');
  if (exercise.exercise_type === 'main_lift' || variation) return exercise.main_lift_family;
}
