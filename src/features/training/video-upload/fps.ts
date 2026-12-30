export function fpsBucket(rate: number | null) {
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return 'unknown';
  if (rate >= 27 && rate <= 33) return '30';
  if (rate >= 54 && rate <= 66) return '60';
  return 'other';
}

// Native null is a completed probe with no override. Undefined means the probe failed.
export async function readOptionalRate(read: () => Promise<number | null>): Promise<number | null | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1000); }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
