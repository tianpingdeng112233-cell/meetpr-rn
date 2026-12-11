import { test, expect } from '@jest/globals';
import { UploadRetryScheduler } from '../retry-scheduler';

test.each([
  [1, 60000],
  [2, 120000],
  [3, 300000],
  [4, 600000],
  [5, 900000],
])('network failure %i waits %i ms', (failureCount, delay) => {
  expect(
    UploadRetryScheduler({
      failureCount,
      firstFailureAt: 1000,
      lastFailureAt: 1000,
      now: 1000,
      failure: 'network',
    }),
  ).toEqual({ kind: 'scheduled', retryAt: 1000 + delay });
});
const base = {
  failureCount: 1,
  firstFailureAt: 0,
  lastFailureAt: 0,
  now: 0,
  failure: 'network' as const,
};
test('network restoration jumps the queue, including after 35 minutes', () => {
  expect(UploadRetryScheduler({ ...base, networkRestored: true })).toEqual({
    kind: 'immediate',
  });
  expect(
    UploadRetryScheduler({ ...base, networkRestored: true, now: 2100000 }),
  ).toEqual({ kind: 'immediate' });
});
test('deterministic failures are terminal; network retries plateau', () => {
  expect(UploadRetryScheduler({ ...base, failure: 'deterministic' })).toEqual({
    kind: 'terminal',
  });
  expect(UploadRetryScheduler({ ...base, failureCount: 7 })).toEqual({
    kind: 'scheduled', retryAt: 900000,
  });
});
test('restart waits only the remaining delay', () => {
  expect(UploadRetryScheduler({ ...base, now: 30000 })).toEqual({
    kind: 'scheduled',
    retryAt: 60000,
  });
  expect(UploadRetryScheduler({ ...base, now: 60000 })).toEqual({
    kind: 'immediate',
  });
  expect(
    UploadRetryScheduler({
      ...base,
      failureCount: 5,
      lastFailureAt: 1200000,
      now: 1200000,
    }),
  ).toEqual({ kind: 'scheduled', retryAt: 2100000 });
});
test('the first unknown failure backs off before retrying', () => {
  expect(UploadRetryScheduler({ ...base, failure: 'unknown' })).toEqual({
    kind: 'scheduled',
    retryAt: 60000,
  });
});
