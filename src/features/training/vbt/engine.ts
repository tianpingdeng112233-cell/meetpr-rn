import { z } from 'zod';
import type { LiftFamily } from '@/domain/e1rm';

// Times are seconds on the original for the circle and trim, clip-relative for analysis output.
// Position is normalized to the video frame. Radius is a fraction of frame width.
export const circleSchema = z.object({ time: z.number(), x: z.number(), y: z.number(), radius: z.number().positive() });
export type PlateCircle = z.infer<typeof circleSchema>;
export type Clip = { uri: string; startSeconds: number; endSeconds: number };
export type AnalysisInput = Clip & { lift: LiftFamily; circle: PlateCircle; diameterM: number; expectedReps: number | null };

const reason = z.enum(['outOfFrame', 'angle', 'shake', 'dark', 'compressed']).nullable();
export const resultSchema = z.object({
  engineVersion: z.string(), metricVersion: z.string(), reason,
  reps: z.array(z.object({
    start: z.number(), bottom: z.number(), top: z.number(), end: z.number(),
    meanSpeed: z.number(), travelCm: z.number(), reason,
  })),
  frames: z.array(z.object({ time: z.number(), x: z.number(), y: z.number(), valid: z.boolean(), velocity: z.number() })),
});
export type SpeedResult = z.infer<typeof resultSchema>;

export interface SpeedEngine {
  suggest(uri: string): Promise<PlateCircle>;
  analyse(input: AnalysisInput, signal: AbortSignal, progress: (fraction: number) => void): Promise<SpeedResult>;
}

export type AnalysisState =
  | { page: 'circle'; failed?: boolean }
  | { page: 'analysing'; progress: number }
  | { page: 'replay'; result: SpeedResult };

export async function analyse(engine: SpeedEngine, input: AnalysisInput, signal: AbortSignal, show: (state: AnalysisState) => void) {
  const cancel = () => show({ page: 'circle' });
  if (signal.aborted) return cancel();
  signal.addEventListener('abort', cancel, { once: true });
  const progress = (value: number) => {
    if (!signal.aborted) show({ page: 'analysing', progress: value });
  };
  try {
    progress(0);
    const result = await engine.analyse(input, signal, progress);
    if (!signal.aborted) show({ page: 'replay', result });
  } catch {
    if (!signal.aborted) show({ page: 'circle', failed: true });
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
