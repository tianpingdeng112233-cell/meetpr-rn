import { expect, test } from '@jest/globals';
import { updateNotes } from '../catalog';
import { selectPages, seenVersion } from '../selection';

const student = { bound: true, coached: true, returning: true };
test('skipping a release merges newest first, stable within each release, capped at five eligible pages', () => {
  const newer = updateNotes.map((page) => ({ ...page, version: 2 }));
  const all = [...updateNotes, ...newer];
  expect(selectPages(all, 0, student)).toEqual([...newer, updateNotes[0], updateNotes[1]]);
  expect(selectPages(all, 1, student)).toEqual(newer);
  expect(selectPages(all, 2, student)).toEqual([]);
});

test('only returning, bound, coached students see this release', () => {
  expect(selectPages(updateNotes, 0, student).map((p) => p.demo)).toEqual(['dates', 'history', 'picker']);
  for (const field of ['bound', 'coached', 'returning']) {
    expect(selectPages(updateNotes, 0, { ...student, [field]: false })).toEqual([]);
  }
});

test('only positive integer update keys advance the higher of local and server progress', () => {
  const keys = ['student_unknown', 'student_update_12x', 'student_update_3.5', 'student_update_2', 'student_update_10'];
  expect(seenVersion(1, keys)).toBe(10);
  expect(seenVersion(11, keys)).toBe(11);
});
