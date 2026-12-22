import { test, expect } from '@jest/globals';
import { calculateE1RM } from '../calculator';
import { resolvePctAnchor, resolveTopSetDrop, type PctAnchorInput } from '../pct-anchor';
const input: PctAnchorInput = {
  percentage: 72.5,
  anchor: 'registered_1rm',
  family: 'squat',
  registeredOneRMKg: 200,
  currentE1RMKg: 220,
  exerciseId: 'squat',
  sortOrder: 2,
  sameDaySets: [],
};
test.each([
  ['registered_1rm', 145],
  ['e1rm', 157.5],
] as [PctAnchorInput['anchor'], number][])(
  'resolves %s with 2.5 kg floor',
  (anchor, kg) =>
    expect(resolvePctAnchor({ ...input, anchor }).resolvedKg).toBe(kg),
);
test('top set is max eligible earlier exercise block, not a later/failed/zero-rep/different lift', () => {
  const good = {
    exerciseId: 'squat',
    sortOrder: 1,
    weightKg: 180,
    reps: 1,
    completed: true,
    failed: false,
  };
  expect(
    resolvePctAnchor({
      ...input,
      anchor: 'top_set',
      sameDaySets: [
        good,
        { ...good, weightKg: 190 },
        { ...good, weightKg: 300, sortOrder: 2 },
        { ...good, weightKg: 300, failed: true },
        { ...good, weightKg: 300, reps: 0 },
        { ...good, weightKg: 300, exerciseId: 'bench' },
      ],
    }),
  ).toMatchObject({ resolvedKg: 137.5, anchorKg: 190, source: 'top_set' });
});
test.each([
  [{ family: null }, 'unsupportedExercise'],
  [{ registeredOneRMKg: null }, 'missingRegisteredOneRM'],
  [{ anchor: 'top_set' }, 'topSetNotCompleted'],
] as [Partial<PctAnchorInput>, string][])(
  'explains unresolved %j',
  (fields, reason) =>
    expect(resolvePctAnchor({ ...input, ...fields })).toMatchObject({
      resolvedKg: null,
      reason,
    }),
);
test('e1RM falls back to registered, then unresolved', () => {
  expect(
    resolvePctAnchor({ ...input, anchor: 'e1rm', currentE1RMKg: null }),
  ).toMatchObject({ resolvedKg: 145, source: 'fallbackToRegisteredOneRM' });
  expect(
    resolvePctAnchor({
      ...input,
      anchor: 'e1rm',
      currentE1RMKg: null,
      registeredOneRMKg: null,
    }).reason,
  ).toBe('missingRegisteredOneRM');
});
test.each([0, -1, 0.1])(
  'non-positive rounded weight is null (%s percent)',
  (percentage) =>
    expect(resolvePctAnchor({ ...input, percentage }).resolvedKg).toBeNull(),
);

test('an 80% e1RM prescription uses the recalibrated current estimate', () => {
  const result = resolvePctAnchor({ ...input, anchor: 'e1rm', percentage: 80,
    currentE1RMKg: calculateE1RM(100, 5, 8) });
  expect(result.anchorKg).toBeCloseTo(123.30, 2);
  expect(result.resolvedKg).toBe(97.5);
});

const top = {
  exerciseId: 'squat',
  sortOrder: 2,
  planExerciseId: 'current',
  setNumber: 1,
  weightKg: 203,
  reps: 3,
  completed: true,
  failed: false,
};
const previous = { ...top, planExerciseId: 'earlier', sortOrder: 1, weightKg: 250 };
const current = {
  ...input,
  anchor: 'top_set' as const,
  planExerciseId: 'current',
  setNumber: 5,
  percentage: 90,
};

test('129 earlier local prescriptions own the anchor even before completion, excluding references', () => {
  const references = [
    { ...top, setNumber: 3, weightKg: 260, referencesTopSet: true },
    { ...top, setNumber: 4, weightKg: 270, referencesTopSet: true },
  ];
  const other = [previous, ...references, { ...top, setNumber: 6, weightKg: 300 }];
  expect(
    resolvePctAnchor({ ...current, sameDaySets: [...other, top, { ...top, setNumber: 2, weightKg: 200 }] }),
  ).toMatchObject({ anchorKg: 203, resolvedKg: 182.5 });
  expect(
    resolvePctAnchor({ ...current, sameDaySets: [...other, { ...top, completed: false }] }),
  ).toMatchObject({ resolvedKg: null, reason: 'topSetNotCompleted' });
  expect(resolvePctAnchor({ ...current, sameDaySets: other }).anchorKg).toBe(250);
});

test('129 subtracts each drop without plate rounding and withholds nonpositive results', () => {
  const resolve = (weightKg: number, dropKg: number) =>
    resolveTopSetDrop({ ...current, sameDaySets: [{ ...top, weightKg }] }, dropKg);
  expect([5, 7.5, 10].map((drop) => resolve(100, drop)?.resolvedKg)).toEqual([95, 92.5, 90]);
  expect(resolve(203, 7.5)).toEqual({ anchorKg: 203, resolvedKg: 195.5 });
  expect(resolve(20.1, 10)?.resolvedKg).toBe(10.1);
  expect(resolve(100.25, 10)?.resolvedKg).toBe(90.25);
  expect(resolve(5, 10)).toBeNull();
  expect(resolve(10, 10)).toBeNull();
  expect(resolveTopSetDrop({ ...current, sameDaySets: [previous] }, 10)?.resolvedKg).toBe(240);
});

test('130 only the named set supplies a reference, even without a lift family', () => {
  const target = { ...top, rowKey: 'custom', exerciseId: 'accessory', setNumber: 2, weightKg: 190 };
  const reference = { rowKey: 'custom', setNumber: 2, actualKg: 210 };
  const resolve = (changes: Partial<typeof target>) => ({
    ...current, family: null, percentage: 92, reference,
    sameDaySets: [previous, { ...target, setNumber: 1, weightKg: 270 }, { ...target, ...changes },
      { ...target, setNumber: 5, weightKg: 220 }, { ...target, setNumber: 7, weightKg: 240 }],
  });
  expect(resolvePctAnchor(resolve({}))).toMatchObject({ anchorKg: 190, resolvedKg: 172.5 });
  expect(resolveTopSetDrop(resolve({ weightKg: 190.25 }), 10)?.resolvedKg).toBe(180.25);
  expect(resolveTopSetDrop(resolve({ weightKg: 10 }), 10)).toBeNull();
  for (const changes of [{ completed: false }, { failed: true }, { reps: 0 }, { weightKg: 0 }, { setNumber: 3 }]) {
    expect(resolvePctAnchor(resolve(changes)).resolvedKg).toBeNull();
    expect(resolveTopSetDrop(resolve(changes), 10)).toBeNull();
  }
  const otherDay = { ...resolve({}), sameDaySets: [previous] };
  expect(resolvePctAnchor(otherDay).resolvedKg).toBe(192.5);
  expect(resolveTopSetDrop(otherDay, 10)?.resolvedKg).toBe(200);
  expect(resolveTopSetDrop({ ...otherDay, reference: { ...reference, actualKg: null } }, 10)).toBeNull();
});
