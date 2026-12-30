import { expect, test } from '@jest/globals';
import { speedLift } from '../entry';

test('only enabled coached competition lifts and barbell variations can start or reopen VBT', () => {
  const squat = { exercise_type: 'main_lift', main_lift_family: 'squat', equipment: null } as const;
  const bench = { exercise_type: 'main_lift_variation', main_lift_family: 'bench', equipment: ['barbell'] } as const;
  expect(speedLift(squat, false)).toBeUndefined();
  expect(speedLift(squat, true)).toBe('squat');
  expect(speedLift(bench, true)).toBe('bench');
  expect(speedLift({ ...bench, equipment: ['dumbbell'] }, true)).toBeUndefined();
  expect(speedLift({ ...bench, exercise_type: 'accessory' }, true)).toBeUndefined();
  expect(speedLift({ ...squat, main_lift_family: null }, true)).toBeUndefined();
  expect(speedLift(undefined, true)).toBeUndefined();
});
