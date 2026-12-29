import { File, Paths } from 'expo-file-system';
import { z } from 'zod';
import { circleSchema, resultSchema, type Clip } from './engine';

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
export type ReplaySpeed = { target: SpeedSet; localVideoId?: string; createdAt: number };
export type SpeedHandoff = { original: Clip; measurement?: Measurement };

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

export function saveSpeed(target: SpeedTarget, measurement: Measurement) {
  const record = storedSchema.parse({ ...measurement, ...target, version: 1 });
  const text = JSON.stringify(record);
  resultFile(target, spare).write(text);
  resultFile(target).write(text);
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
  if (!canBind()) return;
  // A replay can save a newer result for the very same video during the read.
  let superseded = false;
  const unsubscribe = onSpeedSaved(saved => {
    if (saved.studentId === target.studentId && saved.stableSetId === target.stableSetId) superseded = true;
  });
  try {
    const pending = await readSpeed(target);
    if (pending && !pending.attachmentId && !superseded && canBind()) saveSpeed({ ...target, attachmentId }, pending);
  } finally { unsubscribe(); }
}

/** Only an explicit replacement or removal retires a measurement, never the media sweep. */
export function forgetSpeed(target: SpeedTarget) {
  // The spare goes first, so an interrupted removal cannot bring it back.
  for (const file of [resultFile(target, spare), resultFile(target)]) if (file.exists) file.delete();
}
