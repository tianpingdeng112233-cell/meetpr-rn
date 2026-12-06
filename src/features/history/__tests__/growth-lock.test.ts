import { expect, test } from '@jest/globals';
import { growthRowsLocked } from '../model';

test.each<[number, boolean]>([[0, true], [1, false]])('with %i personal set logs, locked is %s', (count, locked) => {
  expect(growthRowsLocked(count)).toBe(locked);
});
