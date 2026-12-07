export type UploadFailure = 'network' | 'deterministic' | 'unknown' | 'session';
export type RetryState = {
  failureCount: number;
  firstFailureAt: number;
  lastFailureAt: number;
  failure: UploadFailure;
};
export type RetryDecision =
  | { kind: 'immediate' }
  | { kind: 'scheduled'; retryAt: number }
  | { kind: 'terminal' };
const DELAYS = [60_000, 120_000, 300_000, 600_000, 900_000];
export function UploadRetryScheduler(
  input: RetryState & { now: number; networkRestored?: boolean },
): RetryDecision {
  if (input.failure === 'deterministic') return { kind: 'terminal' };
  const retryAt = input.lastFailureAt + DELAYS[Math.min(DELAYS.length - 1, Math.max(0, input.failureCount - 1))];
  return input.networkRestored || input.now >= retryAt
    ? { kind: 'immediate' }
    : { kind: 'scheduled', retryAt };
}
