export function fpsBucket(rate: number | null) {
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return 'unknown';
  if (rate >= 27 && rate <= 33) return '30';
  if (rate >= 54 && rate <= 66) return '60';
  return 'other';
}
