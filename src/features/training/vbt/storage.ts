import { File, Paths } from 'expo-file-system';
import { requireNativeModule } from 'expo-modules-core';
import { z } from 'zod';
import { circleSchema, resultSchema } from './engine';

const measurementSchema = z.object({
  result: resultSchema, circle: circleSchema, diameterM: z.number().positive(),
  lift: z.enum(['squat', 'bench', 'deadlift']), exerciseId: z.string(), ordinal: z.number().positive(),
  weightKg: z.number().nullable(), reps: z.number(), measuredAt: z.number(),
  startSeconds: z.number(), endSeconds: z.number(),
});
const storedSchema = measurementSchema.extend({
  version: z.literal(1), studentId: z.string(), stableSetId: z.string(), localVideoId: z.string().optional(), attachmentId: z.string().optional(),
});
export type Measurement = z.infer<typeof measurementSchema>;
export type SpeedTarget = Pick<z.infer<typeof storedSchema>, 'stableSetId' | 'studentId' | 'attachmentId' | 'localVideoId'>;
export type SpeedSet = Omit<SpeedTarget, 'attachmentId' | 'localVideoId'> & Pick<Measurement, 'exerciseId' | 'ordinal' | 'lift'>;
export type ReplaySpeed = Omit<SpeedTarget, 'attachmentId'>;

// One file per set, outside both the upload queue and its media sweep.
// A pending measurement belongs to its set. Once delivered, also match the exact attachment.
function resultFile({ studentId, stableSetId }: SpeedTarget, suffix = '.json') {
  return new File(Paths.document, 'vbt-' + encodeURIComponent(studentId) + '_' + encodeURIComponent(stableSetId) + suffix);
}
// Android truncates before it writes. While the result is rewritten, a complete copy sits here.
const spare = '.new.json';

const listeners = new Set<(target: SpeedTarget) => void>();
/** An open replay can read before its replacement's result is written. */
export function onSpeedSaved(listener: (target: SpeedTarget) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Only work on the same recording slot shares a queue. Reads used for playback stay independent.
const writes = new Map<string, Promise<void>>();
function enqueue(target: SpeedTarget, work: (isLatest: () => boolean) => Promise<void> | void) {
  const key = resultFile(target).uri;
  const previous = writes.get(key) ?? Promise.resolve();
  const isLatest = (): boolean => writes.get(key) === next;
  const next: Promise<void> = previous.catch(() => {}).then(() => work(isLatest))
    .finally(() => { if (isLatest()) writes.delete(key); });
  writes.set(key, next);
  return next;
}

export function saveSpeed(target: SpeedTarget, measurement: Measurement) {
  return enqueue(target, () => writeSpeed(target, measurement));
}

async function writeSpeed(target: SpeedTarget, measurement: Measurement) {
  const record = storedSchema.parse({ ...measurement, ...target, version: 1 });
  const text = JSON.stringify(record);
  const video = requireNativeModule<{ writeSpeedResult(uri: string, text: string): Promise<void> }>('TrainingVideo');
  await video.writeSpeedResult(resultFile(target, spare).uri, text);
  await video.writeSpeedResult(resultFile(target).uri, text);
  listeners.forEach(listener => listener(target));
}

async function readFile(target: SpeedTarget, suffix: string) {
  try {
    const file = resultFile(target, suffix);
    return file.exists ? storedSchema.parse(JSON.parse(await file.text())) : null;
  } catch { return null; }
}

function matches(target: SpeedTarget, data: z.infer<typeof storedSchema>) {
  if (data.studentId !== target.studentId || data.stableSetId !== target.stableSetId) return false;
  if (target.attachmentId && data.attachmentId) return data.attachmentId === target.attachmentId;
  // Binding can fail at delivery. The local recording still identifies its own result.
  if (target.attachmentId && !target.localVideoId) return false;
  return !target.localVideoId || data.localVideoId === target.localVideoId;
}

export async function readSpeed(target: SpeedTarget) {
  // An interrupted save can leave the previous recording's result in the main file.
  for (const suffix of ['.json', spare]) {
    const data = await readFile(target, suffix);
    if (data && matches(target, data)) return data;
  }
  return null;
}

export async function bindSpeedAttachment(target: SpeedTarget, attachmentId: string, signal?: AbortSignal, stillDelivered = () => true) {
  const canBind = () => !signal?.aborted && stillDelivered();
  return enqueue(target, async isLatest => {
    if (!canBind()) return;
    const pending = await readSpeed(target);
    // A replacement queued during the read wins even before its write starts.
    if (pending && !pending.attachmentId && isLatest() && canBind())
      await writeSpeed({ ...target, attachmentId }, pending);
  });
}

/** Only an explicit replacement retires a measurement, never the media sweep. */
export function forgetSpeed(target: SpeedTarget) {
  return enqueue(target, () => {
    // The spare goes first, so an interrupted removal cannot bring it back.
    for (const file of [resultFile(target, spare), resultFile(target)]) if (file.exists) file.delete();
  });
}
