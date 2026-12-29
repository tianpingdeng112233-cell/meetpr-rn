type Point = { time: number; valid: boolean; y: number };
const clamp = (x: number) => Math.min(1, Math.max(0, x));

function height(frames: readonly Point[], time: number) {
  let previous: Point | undefined;
  for (const frame of frames) {
    if (!frame.valid) continue;
    if (frame.time >= time) {
      if (!previous) return frame.y;
      return previous.y + (frame.y - previous.y) * (time - previous.time) / (frame.time - previous.time);
    }
    previous = frame;
  }
  return previous?.y ?? 0;
}

export const flashSeconds = .4;
export function liftProgress(reps: readonly { bottom: number; top: number }[], frames: readonly Point[], time: number) {
  for (let i = reps.length - 1; i >= 0; i--) {
    const { bottom, top } = reps[i];
    if (time < bottom) continue;
    if (time >= top) return i === reps.length - 1 ? 1 : clamp(1 - (time - top - flashSeconds - .9) / .3);
    const low = height(frames, bottom);
    const distance = low - height(frames, top);
    return distance > 0 ? clamp((low - height(frames, time)) / distance) : 0;
  }
  return 0;
}
