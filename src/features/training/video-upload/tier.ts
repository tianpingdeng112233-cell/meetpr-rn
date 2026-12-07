export const SAMPLE_INTERVAL_MS = 15_000;
export const WEAK_PART_BYTES = 1024 * 1024;

export function selectUploadTier(input: {
  sentBytes: number;
  elapsedMs: number;
  remainingBytes: number;
  now: number;
  low?: boolean;
  lastWeakAt?: number;
  newVideo?: boolean;
}): 'normal' | 'low' {
  if (input.low) return 'low';
  if (
    input.newVideo &&
    input.lastWeakAt !== undefined &&
    input.now >= input.lastWeakAt &&
    input.now - input.lastWeakAt < 600_000
  )
    return 'low';
  if (input.sentBytes <= 0 || input.elapsedMs < SAMPLE_INTERVAL_MS) return 'normal';
  return (input.remainingBytes * input.elapsedMs) / input.sentBytes > 120_000 ? 'low' : 'normal';
}
