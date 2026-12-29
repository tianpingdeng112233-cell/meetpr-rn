import { expect, test } from '@jest/globals';
import { speedEntry, speedLift } from '../entry';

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

test('only a local original from today allows measuring, results outlive the clip', () => {
  const now = new Date(2026, 11, 29, 0, 1).getTime();
  const today = { createdAt: now, originalUri: 'file:///original' };
  const yesterday = { ...today, createdAt: now - 120000 };
  expect(speedEntry('deadlift', false, today, now)).toBe('measure');
  expect(speedEntry('squat', false, yesterday, now)).toBeNull();
  expect(speedEntry('bench', false, { createdAt: now }, now)).toBeNull();
  expect(speedEntry('bench', true, { createdAt: yesterday.createdAt }, now)).toBe('result');
  expect(speedEntry(undefined, true, today, now)).toBeNull();
});
