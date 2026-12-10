/** Long enough for slow encoders. Cancellation itself may never settle. */
export async function withVideoDeadline<T>(
  durationMs: number,
  run: (expired: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error('Video processing timed out'), { code: 'VIDEO_PROCESSING_TIMEOUT' }));
      controller.abort();
    }, Math.max(120_000, Number.isFinite(durationMs) ? 8 * durationMs : 0));
  });
  try { return await Promise.race([run(controller.signal), deadline]); }
  finally { clearTimeout(timer); }
}
