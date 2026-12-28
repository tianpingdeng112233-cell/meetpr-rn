import { expect, test } from '@jest/globals';
import type { PlanSet } from '@/api/domains/plans';
import { suggestedWeightRange, type RangeInput } from '../suggested-weight-range';

const set: PlanSet = {
  id: 'target', plan_exercise_id: 'press', set_number: 3, target_reps: 3, target_reps_max: null,
  intensity_mode: 'rpe', target_value: '8', load_mode: 'rpe', target_rpe: '8',
  set_type: 'working', rest_seconds: null, coach_note: null, created_at: '',
};
const now = new Date('2026-12-24T12:00:00Z');
const range = (target: Partial<PlanSet> = {}, input: Partial<RangeInput> = {}) =>
  suggestedWeightRange({ family: 'bench', daySets: [], history: [], registeredKg: 133.3, now, unit: 'kg', ...input })({ ...set, ...target });
const rpeRange = { load_mode: 'rpe_range', rpe_low: '7', rpe_high: '8', target_rpe: null } as const;

test.each<[number, Partial<PlanSet>, 'kg' | 'lb', number, number]>([
  [133.3, {}, 'kg', 112.5, 117.5],
  [133.3, rpeRange, 'kg', 110, 117.5],
  [46.4, {}, 'kg', 37.5, 40],
  [212, rpeRange, 'kg', 172.5, 187.5],
  [264.6, { target_rpe: '6' }, 'kg', 210, 220],
  [133.3, { target_reps_max: 5 }, 'kg', 105, 117.5],
  [133.3, { target_reps: 1, target_rpe: '10' }, 'kg', 130, 137.5],
  [133.3, {}, 'lb', 245, 260],
  [46.4, {}, 'lb', 85, 90],
])('133 e1RM %s, %j in %s gives %s–%s', (registeredKg, target, unit, low, high) => {
  expect(range(target, { registeredKg, unit })).toEqual({ low, high });
});

const completed = {
  exerciseOrder: 0, warmup: false,
  log: {
    id: 'log', student_id: 'student', exercise_id: 'bench', plan_exercise_id: 'press', plan_day_id: null,
    set_index: 0, weight_kg: '115', reps: 3, rpe: '9', completed: true, failed: false, is_warmup: false,
    assumed: false, adhoc: false, logged_at: '', logged_date: '',
  },
};
test('133 after 115×3 @9, the next triple @8 uses the last qualifying set, even across exercises', () => {
  const earlier = { ...completed, log: { ...completed.log, set_index: 3, rpe: '8' } };
  const last = { exerciseOrder: 1, warmup: false, log: { ...completed.log, set_index: 1 } };
  const daySets = [last, earlier, { ...completed, exerciseOrder: 1, log: { ...completed.log, rpe: '7' } }];
  expect(range({}, { daySets })).toEqual({ low: 107.5, high: 115 });
});

test.each([
  { completed: false }, { failed: true }, { assumed: true }, { filled_by: 'hold' as const },
  { is_warmup: true }, { rpe: null }, { rpe: '6.5' }, { coach_rpe: '6' }, { rpe: '10.5' },
  { weight_kg: '0' }, { reps: 0 }, { reps: 11 },
])('133 skips an ineligible later set %j', patch => {
  const daySets = [completed, { ...completed, exerciseOrder: 1, log: { ...completed.log, weight_kg: '150', ...patch } }];
  expect(range({}, { daySets })).toEqual({ low: 107.5, high: 115 });
});

test('133 coach calibration wins, prescribed warmups and deadlift sets over six reps never qualify', () => {
  const daySets = [{ ...completed, log: { ...completed.log, rpe: '6', coach_rpe: '9' } }];
  expect(range({}, { daySets })).toEqual({ low: 107.5, high: 115 });
  expect(range({}, { daySets: [{ ...completed, warmup: true }], registeredKg: null })).toBeNull();
  const deadlift = (reps: number) => range({}, {
    family: 'deadlift', daySets: [{ ...completed, log: { ...completed.log, reps } }], registeredKg: null,
  });
  expect(deadlift(6)).toEqual({ low: 120, high: 125 });
  expect(deadlift(7)).toBeNull();
});

const point = {
  id: 'p', studentId: 'student', exerciseId: 'bench', setLogId: 'old',
  computedAt: new Date('2026-11-26T12:00:00Z'), e1RMKg: 133.3, sourceWeightKg: 133.3,
  sourceReps: 1, sourceRPE: 10, confidence: 'normal', origin: 'logged',
} as const;
test('133 includes exactly 28 days, takes the best and excludes the viewed day even after failure or clearing', () => {
  const history = [point, { ...point, computedAt: now, e1RMKg: 100 },
    { ...point, setLogId: 'log', e1RMKg: 200 }, { ...point, setLogId: 'local:target', e1RMKg: 240 }];
  for (const failed of [false, true]) {
    const daySets = [{ ...completed, log: { ...completed.log, completed: false, failed } }];
    expect(range({}, { daySets, history, dayLogIds: new Set(['local:target']), registeredKg: 90 }))
      .toEqual({ low: 112.5, high: 117.5 });
  }
  expect(range({}, { daySets: [completed], history })).toEqual({ low: 107.5, high: 115 });
});

test.each([
  { computedAt: new Date('2026-11-25T12:00:00Z') }, { computedAt: new Date(now.getTime() + 1) },
  { confidence: 'low' as const }, { sourceRPE: null }, { sourceRPE: 6 }, { sourceCoachRPE: 6 },
  { sourceRPE: 11 }, { sourceWeightKg: 0 }, { sourceReps: 0 }, { sourceReps: 11 },
])('133 ineligible history %j falls back to registration or no range', patch => {
  const history = [{ ...point, ...patch }];
  expect(range({}, { history, registeredKg: 46.4 })).toEqual({ low: 37.5, high: 40 });
  expect(range({}, { history, registeredKg: null })).toBeNull();
});
test('133 history accepts a calibrated RPE of 7, with a six-rep deadlift limit', () => {
  const history = [{ ...point, sourceCoachRPE: 7, sourceRPE: null, sourceReps: 6 }];
  expect(range({}, { history, registeredKg: null })).toEqual({ low: 112.5, high: 117.5 });
  expect(range({}, { history, family: 'deadlift', registeredKg: null })).toEqual({ low: 112.5, high: 117.5 });
  expect(range({}, { history: [{ ...history[0], sourceReps: 7 }], family: 'deadlift', registeredKg: null })).toBeNull();
});

test.each<Partial<PlanSet>>([
  { set_type: 'warmup' }, { set_type: 'amrap' }, { target_reps: 0 }, { target_reps: 13 },
  { target_reps_max: 13 }, { target_reps_max: 2 }, { target_rpe: '5.5' }, { target_rpe: '11' },
  { ...rpeRange, rpe_low: '5' }, { ...rpeRange, rpe_high: '11' }, { ...rpeRange, rpe_low: '9' },
  { load_mode: 'fixed_weight', target_weight: '115' }, { target_weight: '90' },
  { load_mode: 'weight_range', weight_low: '80', weight_high: '85' },
  { load_mode: 'bodyweight' }, { load_mode: 'free_weight' }, { load_mode: 'pct', target_pct: '80' },
  { load_mode: 'rir', rir_target: 2 }, { ref_row_key: 'prior', ref_set_number: 1 }, { top_set_drop_kg: '10' },
  { load_mode: null, target_value: '10', coach_note: '自重' },
])('133 no range for %j', target => {
  expect(range(target)).toBeNull();
});

test('133 only prescribed competition sets qualify, including legacy RPE and 12 reps', () => {
  expect(range({}, { family: null })).toBeNull();
  const suggest = suggestedWeightRange({ family: 'bench', daySets: [], history: [], registeredKg: 133.3, now, unit: 'kg' });
  for (const kind of ['added', 'extra', 'warmup'] as const) expect(suggest(set, kind)).toBeNull();
  expect(range({ load_mode: null, target_reps: 12 })).toEqual({ low: 82.5, high: 85 });
});
test('133 half steps round up, always leave a step and suppress nonpositive lower bounds', () => {
  expect(range({ target_reps: 1, target_rpe: '10' }, { registeredKg: 150 })).toEqual({ low: 147.5, high: 155 });
  expect(range({}, { registeredKg: 2 })).toBeNull();
});
