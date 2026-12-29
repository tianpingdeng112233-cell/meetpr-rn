import { measuredAttachment, videoListLimit } from '../vbt/measured-attachment';
import { VBT_ENABLED } from '../constants';
import { deliveryEvent } from './telemetry';
import { SetLogUpsertRequestSchema, type SetLogUpsertRequest } from '@/api/domains/sets';
import { videosRepository, type StudentVideo } from '@/api/domains/videos';
import AsyncStorage from '@/demo/storage';
import { t } from '@/i18n';
import { z } from 'zod';
import { reportVideoProcessingFailure } from './diagnostics';
import { create } from 'zustand';

import {
  EMPTY_VIDEO_UPLOAD,
  type VideoUploadEvent,
  type VideoUploadRecord,
  videoUploadReducer,
} from './model';

const VIDEO_UPLOAD_STORAGE_KEY = 'training.videoUploads.v1';

const SelectedVideoSchema = z.object({
  savedToPhotos: z.boolean().optional(),
  uri: z.string(),
  width: z.number(),
  height: z.number(),
  durationMs: z.number().nullable(),
  mimeType: z.string().nullable(),
  fileName: z.string().nullable(),
  codec: z.string().nullable(),
  rotationDegrees: z.number(),
});

const VideoUploadRecordSchema = z.object({
  delivery: z.object({ id:z.uuid(), owner:z.string() }).optional().catch(undefined),
  lowFile: z.object({ uri: z.string(), sizeBytes: z.number().positive() }).optional(),
  tierDecision: z.enum(['requested', 'low', 'fallback']).optional(),
  hadNetworkFailure: z.boolean().optional(),
  sessionPartBytes: z.number().positive().optional(),
  restarts: z.number().optional(),
  invalidPartsCount: z.number().optional(),
  reportedCodes: z.array(z.string()).optional(),
  savedToPhotos: z.boolean().optional(),
  logRequest: SetLogUpsertRequestSchema.nullable().default(null).catch(null),
  createdAt: z.number().default(0),
  retry: z
    .object({
      failureCount: z.number(),
      firstFailureAt: z.number(),
      lastFailureAt: z.number(),
      failure: z.enum(['network', 'deterministic', 'unknown', 'session']),
    })
    .nullable()
    .default(null),
  session: z
    .object({
      attachment_id: z.string(),
      upload_id: z.string(),
      part_urls: z.array(
        z.object({ part_number: z.number(), url: z.string() }),
      ),
    })
    .nullable()
    .default(null),
  parts: z
    .array(z.object({ part_number: z.number(), etag: z.string() }))
    .default([]),
  status: z.enum([
    'none',
    'pending',
    'preparing',
    'uploading',
    'uploaded',
    'failed',
    'waiting',
  ]),
  progress: z.number().min(0).max(1),
  source: SelectedVideoSchema.nullable(),
  setLogId: z.string().nullable(),
  localUri: z.string().nullable(),
  sizeBytes: z.number().positive().nullable(),
  prepared: z.boolean(),
  attachmentId: z.string().nullable(),
  errorMessage: z.string().nullable(),
});

const originalSchema = z.object({ uri: z.string(), startSeconds: z.number(), endSeconds: z.number() }).optional().catch(undefined);
const pendingSchema = z.object({
  uri: z.string(), startSeconds: z.number(), endSeconds: z.number(), retained: z.boolean().optional(),
}).optional().catch(undefined);
const SpeedUploadRecordSchema = VideoUploadRecordSchema.extend({
  localVideoId: z.string().optional().catch(undefined),
  pendingOriginal: pendingSchema,
  speedOriginal: originalSchema,
});

const StoredUploadsSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  abandoned: z.record(z.string(), z.object({studentId: z.string(), stableSetId: z.string(), createdAt: z.number(), uploadId: z.string().optional(), remove: z.boolean().optional(), reportedCodes: z.array(z.string())})).default({}),
  lastWeakAt: z.record(z.string(), z.number()).default({}),
  records: z.record(z.string(), z.unknown()),
  protectedUris: z.array(z.string()).default([]),
});

function uploadKey(studentId: string, stableSetId: string): string {
  return `${studentId}:${stableSetId}`;
}

type UploadRecords = Record<string, VideoUploadRecord>;
let legacyFixture: ((records: UploadRecords) => UploadRecords) | undefined;
let persistChain: Promise<void> = Promise.resolve();
const remoteRequests = new Map<string, symbol>();
const attachmentEdits = new Map<string, Map<symbol, SetLogUpsertRequest | undefined>>();

// Viewing does not count as a pending edit for the workout completion gate.
const replaying = new Map<string, VideoAttachmentSet | null>();

export function holdReplayAttachment(studentId: string, stableSetId: string) {
  const key = uploadKey(studentId, stableSetId);
  replaying.set(key, null);
  return () => {
    const skipped = replaying.get(key);
    replaying.delete(key);
    if (skipped) void hydrateRemoteVideoAttachments(studentId, [skipped]);
  };
}

/** Picker/trim is provisional: refreshes must not replace its original attachment. */
export function preserveVideoAttachment(studentId: string, stableSetId: string, logRequest?: SetLogUpsertRequest): () => void {
  const key = uploadKey(studentId, stableSetId);
  const token = Symbol('attachment edit');
  const edits = attachmentEdits.get(key) ?? new Map<symbol, SetLogUpsertRequest | undefined>();
  edits.set(token, logRequest);
  attachmentEdits.set(key, edits);
  remoteRequests.delete(key);
  useVideoUploadStore.setState(state => ({ attachmentEditRevision: state.attachmentEditRevision + 1 }));
  return () => {
    if (!edits.delete(token)) return;
    remoteRequests.delete(key);
    if (edits.size === 0) attachmentEdits.delete(key);
    useVideoUploadStore.setState(state => ({ attachmentEditRevision: state.attachmentEditRevision + 1 }));
  };
}

/** Provisional copies count as pending for completion without replacing durable originals. */
export function videoUploadsForCompletion(): Readonly<Record<string, VideoUploadRecord>> {
  const records = { ...useVideoUploadStore.getState().records };
  for (const [key, edits] of attachmentEdits) {
    const original = records[key] ?? EMPTY_VIDEO_UPLOAD;
    const request = [...edits.values()].findLast(value => value !== undefined);
    records[key] = { ...original, status: 'pending', logRequest: request ?? original.logRequest };
  }
  return records;
}

// The upload queue only owns the recording identity. A blocked original write
// (including a cleanup retry) must never be part of flushVideoUploads().
const ORIGINALS_KEY = 'training.videoOriginals.v1';
let originalWrites = Promise.resolve();
let originalLoad = Promise.resolve(true);
export const originalsReady = () => originalLoad;
let restored = true;
export const originalsLoaded = () => restored;

export async function persistOriginals() {
  if (!await originalLoad) throw new Error('Originals not loaded');
  const records = Object.fromEntries(Object.entries(useVideoUploadStore.getState().records)
    .filter(([, row]) => row.localVideoId)
    .map(([key, { localVideoId, pendingOriginal, speedOriginal, localUri, status }]) => [key, {
      localVideoId, pendingOriginal, speedOriginal,
      originalCleared: !pendingOriginal && !speedOriginal,
      retired: status === 'uploaded' && !localUri,
    }]));
  const write = () => AsyncStorage.setItem(ORIGINALS_KEY, JSON.stringify({ records }));
  originalWrites = originalWrites.catch(() => undefined).then(write).catch(write);
  return originalWrites;
}

async function restoreOriginals(previous: UploadRecords) {
  const read = () => AsyncStorage.getItem(ORIGINALS_KEY);
  const raw = await read().catch(read);
  if (!raw) return true;
  const saved = JSON.parse(raw).records;
  const records = { ...useVideoUploadStore.getState().records };
  for (const [key, row] of Object.entries(records)) {
    const entry = saved?.[key];
    if (!row.localVideoId || entry?.localVideoId !== row.localVideoId ||
        previous[key]?.localVideoId !== row.localVideoId) continue;
    records[key] = {
      ...row,
      pendingOriginal: pendingSchema.parse(entry.pendingOriginal),
      speedOriginal: originalSchema.parse(entry.speedOriginal),
      ...(entry.retired === true && row.status === 'uploaded' && { localUri: null, lowFile: undefined }),
    };
  }
  useVideoUploadStore.setState({ records });
  return true;
}

function schedulePersist(records: UploadRecords, receipt = false): void {
  const { abandoned, lastWeakAt, protectedUris } = useVideoUploadStore.getState();
  const snapshot = { version: 2, records, abandoned, lastWeakAt, protectedUris };
  if (__DEV__ && legacyFixture) {
    snapshot.version = 1;
    snapshot.records = legacyFixture(records);
  }
  if (VBT_ENABLED) {
    snapshot.records = Object.fromEntries(Object.entries(snapshot.records).map(([key, row]) =>
      [key, row.localVideoId ? { ...row, pendingOriginal: undefined, speedOriginal: undefined } : row]));
  }
  const write = () => AsyncStorage.setItem(VIDEO_UPLOAD_STORAGE_KEY, JSON.stringify(snapshot));
  persistChain = persistChain.catch(() => undefined).then(write);
  if (receipt) persistChain = persistChain.catch(write);
  void persistChain.catch(() => undefined);
}

// A malformed row can still own the only local copy, including either rendition.
function protectLocalUris(value: unknown, protectedUris: Set<string>) {
  if (typeof value === 'string' && value.startsWith('file://')) protectedUris.add(value);
  else if (value && typeof value === 'object') {
    for (const child of Object.values(value)) protectLocalUris(child, protectedUris);
  }
}

type VideoUploadStore = {
  protectedUris: string[];
  abandoned: z.infer<typeof StoredUploadsSchema>['abandoned'];
  lastWeakAt: Record<string, number>;
  attachmentEditRevision: number;
  hydrated: boolean;
  records: Record<string, VideoUploadRecord>;
  hydrate: () => Promise<void>;
  dispatch: (
    studentId: string,
    stableSetId: string,
    event: VideoUploadEvent,
  ) => VideoUploadRecord;
};

export const useVideoUploadStore = create<VideoUploadStore>((set, get) => ({
  abandoned: {}, lastWeakAt: {}, protectedUris: [],
  attachmentEditRevision: 0,
  hydrated: false,
  records: {},
  hydrate: async () => {
    if (get().hydrated) return;
    const records: Record<string, VideoUploadRecord> = {};
    const raw = await AsyncStorage.getItem(VIDEO_UPLOAD_STORAGE_KEY);
    if (get().hydrated) return;
    const parsed = raw ? StoredUploadsSchema.parse(JSON.parse(raw)) : undefined;
    const protectedUris = new Set(parsed?.protectedUris);
    let skipped = false;
    for (const [key, rawRecord] of Object.entries(parsed?.records ?? {})) {
      const record = (VBT_ENABLED ? SpeedUploadRecordSchema : VideoUploadRecordSchema).safeParse(rawRecord);
      if (record.success) records[key] = record.data;
      else {
        skipped = true;
        protectLocalUris(rawRecord, protectedUris);
        reportVideoProcessingFailure('hydrate', { code: 'INVALID_RECORD' });
      }
    }
    if (parsed?.version === 1) {
      for (const record of Object.values(records)) {
        if (!record.retry || record.status === 'uploaded') continue;
        if (record.retry.failure === 'deterministic') {
          if (record.status === 'waiting') record.status = 'failed';
          continue;
        }
        // v1 marked local codec errors as network, but retained the localized transcode message.
        if ((['zh','en','zh-Hant'] as const).some(locale => record.errorMessage === t('student.videoAttachmentViewModel.copy004', [], locale))) {
          record.retry.failure = 'deterministic';
          record.status = 'failed';
          continue;
        }
        // v1 used its unknown bucket for transport backoff. Reclassify on the next real failure.
        if (record.retry.failure === 'unknown') record.retry.failure = 'network';
        record.hadNetworkFailure = true;
        if (record.status === 'failed' || record.status === 'waiting') {
          record.status = 'waiting';
          record.errorMessage = null;
        }
      }
    }
    if (VBT_ENABLED && Object.values(records).some(row => row.localVideoId)) {
      // Hydration of the upload queue never joins optional media I/O.
      restored = false;
      originalLoad = restoreOriginals(records).then(() => { restored = true; return true; }, () => false);
    }
    set({ hydrated: true, protectedUris: [...protectedUris], records: { ...records, ...get().records },
      abandoned: parsed?.abandoned ?? {}, lastWeakAt: parsed?.lastWeakAt ?? {} });
    if (skipped || parsed?.version === 1) schedulePersist(get().records);
  },
  dispatch: (studentId, stableSetId, event) => {
    const key = uploadKey(studentId, stableSetId);
    remoteRequests.delete(key);
    if (replaying.has(key) && (event.type === 'remove' || event.type === 'attach')) replaying.set(key, null);
    const current = get().records[key] ?? EMPTY_VIDEO_UPLOAD;
    const next = videoUploadReducer(current, event);
    if (event.type === 'remove') deliveryEvent(current,'removed');
    else if (event.type === 'attach') deliveryEvent(current,'replaced');
    else if (next.status === 'failed' && current.status !== 'failed') deliveryEvent(next,'failed');
    else if (next.status === 'uploaded' && current.status !== 'uploaded') deliveryEvent(next,'linked');
    const records = { ...get().records };
    if (next.status === 'none') delete records[key];
    else records[key] = next;
    let abandoned = get().abandoned;
    if (current.session && !next.session && ['sessionExpired', 'lowPrepared', 'lowFileMissing', 'attach', 'remove'].includes(event.type)) {
      abandoned = { ...abandoned, [current.session.attachment_id]: {
        studentId, stableSetId, createdAt: current.createdAt,
        ...(__DEV__ ? { uploadId: current.session.upload_id } : {}),
        remove: event.type === 'attach' || event.type === 'remove',
        reportedCodes: current.reportedCodes ?? [],
      } };
    }
    set({ records, abandoned });
    if (!VBT_ENABLED || event.type !== 'speedOriginal')
      schedulePersist(records, VBT_ENABLED && !!next.localVideoId && event.type === 'succeeded');
    return next;
  },
}));

export function selectVideoUpload(
  studentId: string,
  stableSetId: string,
): (state: VideoUploadStore) => VideoUploadRecord {
  const key = uploadKey(studentId, stableSetId);
  return (state) => state.records[key] ?? EMPTY_VIDEO_UPLOAD;
}

export async function hydrateVideoUploads(): Promise<void> {
  await useVideoUploadStore.getState().hydrate();
}

export type VideoAttachmentSet = { stableSetId: string; setLogId: string; readyVideoId?: string | null };

/** One student-wide fetch; only the selected day's existing logs are reconciled. */
export async function hydrateRemoteVideoAttachments(
  studentId: string,
  sets: readonly VideoAttachmentSet[],
): Promise<void> {
  if (!studentId || sets.length === 0) return;
  const request = Symbol('remote attachments');
  const keys = sets.map(({ stableSetId }) => uploadKey(studentId, stableSetId));
  try {
    await hydrateVideoUploads();
    keys.forEach((key) => remoteRequests.set(key, request));
    const { videos } = await videosRepository.list(studentId);
    const bySetLog = new Map<string, StudentVideo[]>();
    for (const video of videos) {
      if (!video.set_log_id) continue;
      const group = bySetLog.get(video.set_log_id) ?? [];
      group.push(video);
      bySetLog.set(video.set_log_id, group);
    }
    const measured = new Map<string, string>();
    if (VBT_ENABLED && videos.length >= videoListLimit) {
      await Promise.all(sets.map(async ({ stableSetId, setLogId, readyVideoId }) => {
        if (bySetLog.has(setLogId)) return;
        const id = await measuredAttachment(studentId, stableSetId, readyVideoId);
        if (id) measured.set(stableSetId, id);
      }));
    }
    const records = { ...useVideoUploadStore.getState().records };
    for (const set of sets) {
      const { stableSetId, setLogId } = set;
      const key = uploadKey(studentId, stableSetId);
      // Local mutations and newer refreshes win over an in-flight response.
      if (remoteRequests.get(key) !== request) continue;
      if (replaying.has(key)) {
        replaying.set(key, set);
        continue;
      }
      if (attachmentEdits.has(key)) continue;
      const remote = bySetLog.get(setLogId) ?? [];
      const current = records[key];
      if (current) {
        if (
          current.status === 'uploaded' &&
          current.setLogId === setLogId &&
          current.attachmentId !== measured.get(stableSetId) &&
          !remote.some((video) => video.id === current.attachmentId)
        ) delete records[key];
        continue;
      }
      const video = remote[0];
      const attachmentId = video?.id ?? measured.get(stableSetId);
      if (!attachmentId) continue;
      records[key] = {
        ...EMPTY_VIDEO_UPLOAD,
        status: 'uploaded',
        progress: 1,
        attachmentId,
        setLogId,
        sizeBytes: video?.size_bytes ?? null,
        createdAt: video ? Date.parse(video.created_at) : 0,
      };
    }
    useVideoUploadStore.setState({ records });
    schedulePersist(records);
    await flushVideoUploads();
  } catch {
    // Attachment refresh must never block recording; the next refresh retries.
  } finally {
    keys.forEach((key) => {
      if (remoteRequests.get(key) === request) remoteRequests.delete(key);
    });
  }
}

/** Late remote receipts still persist while the debug upgrade fixture is awaiting reload. */
export async function persistLegacyFixture(overlay: (records: UploadRecords) => UploadRecords) {
  if (!__DEV__) return;
  legacyFixture = overlay;
  try {
    schedulePersist(useVideoUploadStore.getState().records);
    await flushVideoUploads();
  } catch (error) {
    legacyFixture = undefined;
    throw error;
  }
}

export function resetVideoUploadStoreForTests(): void {
  originalWrites = Promise.resolve();
  originalLoad = Promise.resolve(true);
  restored = true;
  legacyFixture = undefined;
  persistChain = Promise.resolve();
  remoteRequests.clear();
  attachmentEdits.clear();
  replaying.clear();
  useVideoUploadStore.setState({ hydrated: false, protectedUris: [], abandoned: {}, lastWeakAt: {}, records: {}, attachmentEditRevision: 0 });
}

export async function flushVideoUploads(): Promise<void> {
  await persistChain;
}

export function updateUploadMaintenance(patch: Partial<Pick<VideoUploadStore, 'abandoned' | 'lastWeakAt'>>) {
  useVideoUploadStore.setState(patch);
  schedulePersist(useVideoUploadStore.getState().records);
}
