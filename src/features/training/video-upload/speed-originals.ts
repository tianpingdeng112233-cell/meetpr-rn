import { ToastAndroid } from 'react-native';
import { t } from '@/i18n';
import { coachFeedback } from '@/navigation/student-feedback';
import { readSpeed, saveSpeed, type SpeedHandoff } from '../vbt/storage';
import { SerialTaskQueue } from '../serial-task-queue';
import { removedVideoUris, VIDEO_LOCAL_LIMIT_BYTES } from './local-retention';
import { deleteLocalVideo, holdLocalVideo, localVideoSize, copyOriginalVideo } from './native';
import { originalsReady, persistOriginals, useVideoUploadStore } from './store';
import { trainingVideoTrim } from './training-video-module';
import type { VideoUploadRecord } from './model';

type Identity = { studentId: string; stableSetId: string; localVideoId: string };
type Pending = NonNullable<VideoUploadRecord['pendingOriginal']>;
const records = () => useVideoUploadStore.getState().records;
const tasks = new Set<Promise<void>>();
const copying = new Set<string>();
const sweeps = new SerialTaskQueue();
const unsaved = new WeakSet<Pending>();
const unconfirmed = new Set<string>();
const report = () => coachFeedback.android(t('vbt.localError'), ToastAndroid.LONG);

function background(work: () => Promise<void>) {
  const task = Promise.resolve().then(work).catch(report).finally(() => tasks.delete(task));
  tasks.add(task);
}

// The upload manager never waits for this queue.
export async function flushSpeedOriginals() {
  await originalsReady();
  while (tasks.size) await Promise.all(tasks);
}

export function originalCopyInProgress() {
  return copying.size > 0;
}

export function pendingReceipt(localVideoId: string) {
  unconfirmed.add(localVideoId);
}

export function deliveredOriginal(localVideoId: string) {
  unconfirmed.delete(localVideoId);
  sweepOriginals();
}

function replace(key: string, row: VideoUploadRecord) {
  useVideoUploadStore.setState({ records: { ...records(), [key]: row } });
}

async function readEnd(uri: string, start: number) {
  const end = (await trainingVideoTrim().trimInfo(uri)).durationMs / 1000;
  if (!Number.isFinite(end) || end <= start) throw new Error('Invalid original duration');
  return end;
}

async function keepOriginal(id: Identity, original: Pending, sourceUri?: string) {
  const key = id.studentId + ':' + id.stableSetId;
  const current = () => records()[key]?.localVideoId === id.localVideoId;
  let uri = original.uri;
  if (!original.retained && uri !== sourceUri) {
    const retain = () => copyOriginalVideo(uri);
    uri = (await retain().catch(retain)).uri;
    if (!current()) { deleteLocalVideo(uri); return; }
  }
  const { startSeconds } = original;
  let { endSeconds } = original;
  if (!Number.isFinite(endSeconds) || endSeconds <= startSeconds) {
    // Store the private copy before probing it. setLogReady and transcoding
    // may already have retired the upload source by the time the probe returns.
    if (uri !== original.uri) {
      replace(key, { ...records()[key], pendingOriginal: { ...original, uri, retained: true } });
      await persistOriginals().catch(report);
    }
    const probe = () => readEnd(uri, startSeconds);
    endSeconds = await probe().catch(probe);
  }
  if (!current()) return;
  const clip = { uri, startSeconds, endSeconds };
  unsaved.add(clip);
  useVideoUploadStore.getState().dispatch(id.studentId, id.stableSetId, { type: 'speedOriginal', clip });
  // A failed registration leaves the selection available in memory. Only
  // retire the playable upload copy after the selection is durable.
  await persistOriginals().catch(persistOriginals);
  unsaved.delete(clip);
}

export function retainOriginal(id: Identity, original: Pending, sourceUri?: string,
  measurement?: SpeedHandoff['measurement'], release = holdLocalVideo(original.uri)) {
  if (copying.has(id.localVideoId)) { release(); return; }
  copying.add(id.localVideoId);
  background(async () => {
    try {
      if (records()[id.studentId + ':' + id.stableSetId]?.localVideoId !== id.localVideoId) return;
      if (measurement) {
        try { saveSpeed(id, measurement); }
        catch {
          try { saveSpeed(id, measurement); } catch { report(); }
        }
      }
      await persistOriginals().catch(report);
      await keepOriginal(id, original, sourceUri);
    } finally {
      copying.delete(id.localVideoId);
      release();
      sweepOriginals();
    }
  });
}

export function retireTranscodedSource(key: string, uri: string) {
  background(async () => {
    if (!await originalsReady()) return;
    const row = records()[key];
    if (row?.pendingOriginal?.uri !== uri && row?.speedOriginal?.uri !== uri) deleteLocalVideo(uri);
  });
}

export function recoverOriginals(studentId: string, cleanOrphans: () => void) {
  background(async () => {
    if (!await originalsReady()) return;
    cleanOrphans();
    resumeCopies(studentId);
    sweepOriginals();
  });
}

function resumeCopies(studentId: string) {
  for (const [key, row] of Object.entries(records())) {
    if (!key.startsWith(studentId + ':') || !row.localVideoId || !row.pendingOriginal) continue;
    retainOriginal({ studentId, stableSetId: key.slice(studentId.length + 1), localVideoId: row.localVideoId },
      row.pendingOriginal, row.source?.uri);
  }
}

export function sweepOriginals() {
  background(() => sweeps.enqueue(sweep));
}

async function sweep() {
  if (!await originalsReady()) return;
  let changed = false;
  for (const [key, row] of Object.entries(records())) {
    const clip = row.speedOriginal;
    if (row.status !== 'uploaded' || !row.localVideoId || unconfirmed.has(row.localVideoId) ||
        !clip || unsaved.has(clip) || !localVideoSize(clip.uri) || (!row.localUri && !row.lowFile)) continue;
    replace(key, { ...row, localUri: null, lowFile: undefined });
    removedVideoUris(row).filter(uri => uri !== clip.uri).forEach(deleteLocalVideo);
    changed = true;
  }

  const snapshot = records();
  const today = new Date(Date.now()).toDateString();
  let total = 0;
  const candidates = Object.entries(snapshot).flatMap(([key, row]) => {
    const clip = row.speedOriginal ?? (row.pendingOriginal?.retained ? row.pendingOriginal : undefined);
    // Active uploads can still replace their temporary trim with the original.
    // Count this set once its transfer and copy have settled, in either order.
    if (row.localVideoId && (unconfirmed.has(row.localVideoId) || copying.has(row.localVideoId) ||
        ['pending', 'preparing', 'uploading'].includes(row.status))) return [];
    total += removedVideoUris(row).reduce((sum, uri) => sum + localVideoSize(uri), 0);
    if (!clip || !row.localVideoId) return [];
    if (row.status !== 'uploaded' && [row.source?.uri, row.localUri, row.lowFile?.uri].includes(clip.uri)) return [];
    return [{ key, row, clip, expired: row.status === 'uploaded' && new Date(row.createdAt).toDateString() !== today,
      measured: false }];
  });
  if (total > VIDEO_LOCAL_LIMIT_BYTES) {
    await Promise.all(candidates.map(async item => {
      const { key, row } = item;
      if (row.status !== 'uploaded' || item.expired) return;
      const split = key.indexOf(':');
      item.measured = !!await readSpeed({ studentId: key.slice(0, split), stableSetId: key.slice(split + 1),
        localVideoId: row.localVideoId, attachmentId: row.attachmentId ?? undefined });
    }));
    // The total and the priority order belong to one snapshot. A removal
    // during result lookup can bring the entire cache back under the limit.
    if (records() !== snapshot) {
      if (changed) await persistOriginals();
      sweepOriginals();
      return;
    }
    candidates.sort((a, b) => Number(b.expired) - Number(a.expired) ||
      Number(b.measured) - Number(a.measured) || a.row.createdAt - b.row.createdAt);
  }
  for (const { key, row, clip, expired } of candidates) {
    if (!expired && total <= VIDEO_LOCAL_LIMIT_BYTES) continue;
    if (records()[key] !== row) continue;
    const size = localVideoSize(clip.uri);
    if (deleteLocalVideo(clip.uri)) { report(); continue; }
    replace(key, { ...row, speedOriginal: undefined, pendingOriginal: undefined,
      localUri: row.localUri === clip.uri ? null : row.localUri });
    total -= size;
    changed = true;
  }
  if (changed) await persistOriginals();
}
