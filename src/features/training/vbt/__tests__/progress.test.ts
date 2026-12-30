import { expect, test } from '@jest/globals';
import { liftProgress } from '../progress';

test('fills by vertical travel, holds through the flash, drains, and stays full on the final rep', () => {
  const reps = [{ bottom: 1, top: 2 }, { bottom: 5, top: 6 }];
  const frames = [[1, .8], [1.5, .65], [2, .2], [5, .7], [6, .1]].map(([time, y]) => ({ time, y, valid: true }));
  const at = (seconds: number) => liftProgress(reps, frames, seconds);
  expect(at(.8)).toBe(0);
  expect(at(1.5)).toBeCloseTo(.25);
  expect(at(2)).toBe(1);
  expect(at(3.29)).toBe(1);
  expect(at(3.45)).toBeCloseTo(.5);
  expect(at(3.61)).toBe(0);
  expect(at(5.5)).toBeCloseTo(.5);
  expect(at(60)).toBe(1);
});
