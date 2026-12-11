import { expect, test } from '@jest/globals';
import { convertSet } from '../e1rm-conversion';

test.each([
  [5, 8, 123.3, '81.1%', 4],
  [5, 9.5, 117.6, '85%', 1],
  [12, 10, 147.1, '68%', 0],
  [1, 6, 115.9, '86.3%', 8],
])('100 kg × %i @%f selects the matching percentage cell', (reps, rpe, kg, percent, column) => {
  expect(convertSet(100, reps, rpe)).toEqual({ estimate: kg, percent, reps, column });
});

test('rounds only after converting the estimate to pounds', () => {
  expect(convertSet(100, 5, 9.5, 'lb').estimate).toBe(259.4);
});
