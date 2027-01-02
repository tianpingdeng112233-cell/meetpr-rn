import { expect, test } from '@jest/globals';
import { updateNotes } from '../catalog';
import { chooseLaunchPrompt, selectPages, seenVersion } from '../selection';

const student = { bound: true, coached: true, returning: true };
test('skipping a release merges newest first, stable within each release, capped at five eligible pages', () => {
  const first = updateNotes.filter(page => page.version === 1);
  const newer = first.map((page) => ({ ...page, version: 2 }));
  const all = [...first, ...newer];
  expect(selectPages(all, 0, student)).toEqual([...newer, updateNotes[0], updateNotes[1]]);
  expect(selectPages(all, 1, student)).toEqual(newer);
  expect(selectPages(all, 2, student)).toEqual([]);
});

test('only returning, bound, coached students see this release', () => {
  const enabled = { ...student, daySkipEnabled: true };
  expect(selectPages(updateNotes, 1, enabled).map(p => p.demo)).toEqual(['daySkip', 'failureReps']);
  expect(selectPages(updateNotes, 0, enabled).map(p => p.demo)).toEqual(['daySkip', 'failureReps', 'dates', 'history', 'picker']);
  expect(selectPages(updateNotes, 1, student).map(page => page.demo)).toEqual(['failureReps']);
  expect(selectPages(updateNotes, 0, student).map((p) => p.demo)).toEqual(['failureReps', 'dates', 'history', 'picker']);
  for (const field of ['bound', 'coached', 'returning']) {
    expect(selectPages(updateNotes, 0, { ...enabled, [field]: false })).toEqual([]);
  }
});

test('only positive integer update keys advance the higher of local and server progress', () => {
  const keys = ['student_unknown', 'student_update_12x', 'student_update_3.5', 'student_update_2', 'student_update_10'];
  expect(seenVersion(1, keys)).toBe(10);
  expect(seenVersion(11, keys)).toBe(11);
});

test('B5 privacy, plan, updates and phone share one launch slot', () => {
  const ready = { used: false, idle: true, planVisible: false, updates: false, checked: true, needsPhone: true };
  expect(chooseLaunchPrompt(ready)).toBe('phone');
  expect(chooseLaunchPrompt({ ...ready, updates: true })).toBe('updates');
  expect(chooseLaunchPrompt({ ...ready, updates: true, planVisible: true })).toBe('plan');
  expect(chooseLaunchPrompt({ ...ready, updates: true, used: true })).toBeNull();
  for (const block of [{ idle: false }, { checked: false }, { needsPhone: false }, { used: true }]) {
    expect(chooseLaunchPrompt({ ...ready, ...block })).toBeNull();
  }
});

test('150 enabling day skip after the failure page was acknowledged still shows the skip page', () => {
  const [failure] = selectPages(updateNotes, 1, student);
  expect(failure).toMatchObject({ demo: 'failureReps', version: 2 });
  expect(selectPages(updateNotes, failure.version, student)).toHaveLength(0);
  expect(selectPages(updateNotes, failure.version, { ...student, daySkipEnabled: true }))
    .toMatchObject([{ demo: 'daySkip', version: 3 }]);
});
