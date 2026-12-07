import { expect, test } from '@jest/globals';
import { selectUploadTier } from '../tier';

const sample = { sentBytes: 150000, elapsedMs: 15000, remainingBytes: 1200001, now: 1000000 };
test.each([
  [{}, 'low'],
  [{ remainingBytes: 1200000 }, 'normal'],
  [{ elapsedMs: 14000 }, 'normal'],
  [{ sentBytes: 0 }, 'normal'],
  [{ newVideo: true, sentBytes: 0, lastWeakAt: 400001 }, 'low'],
  [{ newVideo: true, sentBytes: 0, lastWeakAt: 400000 }, 'normal'],
  [{ low: true, remainingBytes: 1 }, 'low'],
])('selects the upload tier for %j', (overrides, expected) => {
  expect(selectUploadTier({ ...sample, ...(overrides as object) })).toBe(expected);
});
