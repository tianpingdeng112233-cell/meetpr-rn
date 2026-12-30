import { expect, test } from '@jest/globals';
import { fpsBucket } from '../fps';

test.each([
  [26.9, 'other'], [27, '30'], [29.97, '30'], [30, '30'], [33, '30'], [33.1, 'other'],
  [53.9, 'other'], [54, '60'], [59.94, '60'], [60, '60'], [66, '60'], [66.1, 'other'],
  [0, 'unknown'], [-1, 'unknown'], [NaN, 'unknown'], [Infinity, 'unknown'], [null, 'unknown'],
] satisfies [number | null, string][])('average frame rate %s maps to %s', (rate, expected) => {
  expect(fpsBucket(rate)).toBe(expected);
});
