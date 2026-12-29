import { ApiError } from '@/api/client';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { coachFeedback } from '@/navigation/student-feedback';
import { speedEntry } from '../../vbt/entry';
import { bindSpeedAttachment, readSpeed, saveSpeed } from '../../vbt/storage';
import { startRecordingSave, videoTranscodes } from '../recording-gallery';
import { configure, flushNow, resetAnalyticsForTests } from '@/analytics/client';
import { LEGAL_ACCEPTED_VERSION_KEY } from '@/analytics/storage';
import { LEGAL_VERSION } from '@/analytics/legal';
import { useSessionStore } from '@/api/session';
import { plansRepository } from '@/api/domains/plans';
import { setsRepository } from '@/api/domains/sets';
import { accountSetSync } from '../../set-sync/runtime';
import { uploadsRepository } from '@/api/domains/uploads';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { flushSpeedOriginals } from '../speed-originals';
import { videoUploadManager } from '../manager';
import { flushVideoUploads, resetVideoUploadStoreForTests, useVideoUploadStore } from '../store';
import * as Compressor from 'react-native-compressor';
import type { TrackMetadata } from '../passthrough';
import { deleteLocalVideo, VideoNativeError, prepareLowVideo } from '../native';
import { EMPTY_VIDEO_UPLOAD, type SelectedVideo, type VideoUploadRecord } from '../model';

const mockTexts = new Map<string, string>();
const mockFiles = new Map<string, number>();
const mockOperations: string[] = [];
const mockCopyErrors: unknown[] = [];
let mockSequence = 0;
let mockCopyWait: Promise<void> | undefined;
let mockCopyFailure: Error | null = null;
let mockRejectCopyOnce: string | undefined;
let mockOnCopy: ((uri: string, destination: string) => void) | undefined;
let mockDeleteFailure: string | null = null;
let mockOnCopied: (() => void) | undefined;
let mockNeedsTranscode = false;
let mockResultFailures = 0;
let mockOnResultRead: (() => Promise<void>) | undefined;
const mockTrimInfo = jest.fn(async () => ({ displayWidth: 720, displayHeight: 1280, durationMs: 4000 }));
const mockStripLocation = jest.fn(async (_uri: string, _inspectOnly: boolean) => false);
const mockReadTracks = jest.fn(async (): Promise<TrackMetadata> => ({ codec: mockNeedsTranscode ? 'hevc' : 'h264', width: 1280, height: 720, bitrate: 700000, audio: null }));
const mockSampleRate = jest.fn<(uri: string) => Promise<number>>();
const mockLowExport = jest.fn(async (_uri: string, target: string, _fps: number, _videoRate: number, _audioRate: number, _channels: number) => {
  mockFiles.set(target, 175000);
});
const mockReadMetadata = jest.fn(async (uri: string) => {
  mockOperations.push(`prepare:${uri}:${mockFiles.get(uri) ?? 0}`);
  return { duration: 4, width: 1280, height: 720 };
});
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/analytics', () => ({ AnalyticsEvent: { MediaUpload: 'media_upload' }, track: jest.fn(async () => {}) }));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => () => {}) }));
jest.mock('expo-notifications', () => ({ setNotificationHandler: jest.fn() }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core'),
  uuid: { v4: () => `retained-${++mockSequence}` },
  requireNativeModule: (name: string) => name === 'TrainingVideo'
    ? { stripVideoLocation: mockStripLocation, readTracks: mockReadTracks, sampleFrameRate:mockSampleRate, exportLowVideo:mockLowExport, cancelLowVideo:async()=>{},
      trimInfo: mockTrimInfo }
    : jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core').requireNativeModule(name),
}));
jest.mock('react-native-compressor', () => ({
  getVideoMetaData: (uri: string) => mockReadMetadata(uri),
  Video: {
    cancelCompression: jest.fn(),
    compress: jest.fn(async () => {
      const uri = 'file:///cache/11111111-1111-4111-8111-111111111111.mp4';
      mockFiles.set(uri, 200000);
      return uri;
    }),
  },
}));
const mockUploadAsync = jest.fn(async () => ({ status: 200, headers: { ETag: 'etag' }, body: '' }));
jest.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  createUploadTask: () => ({
    uploadAsync: () => mockUploadAsync(),
    cancelAsync: async () => {},
  }),
}));
jest.mock('@/api/domains/uploads', () => ({ uploadsRepository: {
  initiate: jest.fn(async () => ({ attachment_id: 'attachment', upload_id: 'upload', part_urls: [{ part_number: 1, url: 'https://upload.test/1' }] })),
  complete: jest.fn(async () => ({ id: 'attachment' })),
  abort: jest.fn(async () => {}), remove: jest.fn(async () => {}),
} }));
jest.mock('expo-file-system', () => {
  const path = (parts: (string | { uri: string })[]) => parts.map((p) => (typeof p === 'string' ? p : p.uri).replace(/\/$/, '')).join('/');
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = path(parts); }
    get exists() { return mockFiles.has(this.uri); }
    get size() { return mockFiles.get(this.uri) ?? 0; }
    get name() { return this.uri.split('/').pop()!; }
    copy(destination: File) {
      mockOperations.push(`copy:${this.uri}`);
      mockOnCopy?.(this.uri, destination.uri);
      if (this.uri === mockRejectCopyOnce) {
        mockRejectCopyOnce = undefined;
        return Promise.reject(new Error('copy interrupted'));
      }
      // SDK 57 dispatches copy to an Android coroutine, after JS returns.
      const pending = new Promise<void>((resolve, reject) => setTimeout(async () => {
        await mockCopyWait;
        const failure = mockCopyFailure ?? (!this.exists ? new Error(`NoSuchFileException: ${this.uri}`) : null);
        if (failure) { mockCopyErrors.push(failure); reject(failure); return; }
        mockFiles.set(destination.uri, this.size);
        mockOnCopied?.();
        resolve();
      }, 0));
      return pending;
    }
    delete() {
      if (mockDeleteFailure && this.uri.includes(mockDeleteFailure)) throw new Error('Native delete rejected');
      mockOperations.push(`delete:${this.uri}`); mockFiles.delete(this.uri);
    }
    open() { return { offset: 0, readBytes: (size: number) => new Uint8Array(size), close: () => {} }; }
    write(bytes: Uint8Array | string) {
      if (this.uri.endsWith('.new.json') && mockResultFailures > 0) {
        mockResultFailures--;
        throw new Error('result write failed');
      }
      if (typeof bytes === 'string') mockTexts.set(this.uri, bytes);
      mockFiles.set(this.uri, bytes.length);
    }
    async text() {
      const value = mockTexts.get(this.uri);
      const read = mockOnResultRead;
      mockOnResultRead = undefined;
      if (read) await read();
      return value;
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) { this.uri = path(parts); }
    create() {}
    get exists() { return false; }
    list() { return [...mockFiles.keys()].filter((uri) => uri.startsWith(`${this.uri}/`)).map((uri) => new File(uri)); }
  }
  return { File, Directory, Paths: { document: { uri: 'file:///documents/' }, cache: { uri: 'file:///cache/' } } };
});

const id = { studentId: 'student', stableSetId: 'set' };
const source: SelectedVideo = { uri: 'file:///cache/ImagePicker/sample.mp4', width: 1280, height: 720, durationMs: 4000, mimeType: 'video/mp4', fileName: 'sample.mp4', codec: null, rotationDegrees: 0 };
test.each([
  new Error("fetch failed: Call to function 'NativeRequest.start' has been rejected. Cannot cast value for field 'headers'"),
  new TypeError('Native upload arguments cannot be cast'),
])('native upload rejection remains retryable and persists its message: $message', async (error) => {
  mockUploadAsync.mockRejectedValueOnce(error);
  await videoUploadManager.attach(id, source, async () => 'set-log');
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'waiting', retry: { failure: 'network', failureCount: 1 }, errorMessage: error.message,
  });
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'waiting', retry: { failure: 'network', failureCount: 1 }, errorMessage: error.message,
  });
});
afterEach(() => {
  resetAnalyticsForTests();
  useSessionStore.setState({ user: null });
  jest.restoreAllMocks();
});
beforeEach(async () => {
  await AsyncStorage.clear();
  resetVideoUploadStoreForTests();
  mockTexts.clear();
  mockFiles.clear();
  mockOperations.length = 0;
  mockCopyErrors.length = 0;
  mockCopyFailure = null;
  mockRejectCopyOnce = undefined;
  mockOnCopy = undefined;
  mockCopyWait = undefined;
  mockDeleteFailure = null;
  mockOnCopied = undefined;
  mockNeedsTranscode = false;
  mockResultFailures = 0;
  mockOnResultRead = undefined;
  mockTrimInfo.mockClear();
  mockStripLocation.mockClear();
  mockReadMetadata.mockClear();
  mockReadTracks.mockClear();
  jest.mocked(Compressor.Video.compress).mockClear();
  mockFiles.set(source.uri, 350000);
});

test('one attach retains the picker source through the immediate sweep and prepares the nonempty copy', async () => {
  let releaseLog!: (value: string) => void;
  let enteredEnsure!: () => void;
  const log = new Promise<string>((resolve) => { releaseLog = resolve; });
  const ensuring = new Promise<void>((resolve) => { enteredEnsure = resolve; });
  const attaching = videoUploadManager.attach(id, source, () => { enteredEnsure(); return log; });
  await ensuring;
  const record = useVideoUploadStore.getState().records['student:set'];
  try {
    // attach's immediate sweep has completed, while preparation is still gated.
    expect(record.prepared).toBe(false);
    expect(record.source?.uri).toMatch(/^file:\/\/\/documents\/training-videos\//);
    expect(mockFiles.has(source.uri)).toBe(false);
    expect(mockFiles.get(record.source!.uri)).toBe(350000);
    expect(mockReadMetadata).not.toHaveBeenCalled();
    const persisted = JSON.parse((await AsyncStorage.getItem('training.videoUploads.v1'))!);
    expect(persisted.records['student:set'].source.uri).toBe(record.source!.uri);
  } finally {
    releaseLog('set-log');
    await attaching;
  }
  expect(mockStripLocation).toHaveBeenCalledTimes(1);
  expect(mockStripLocation).toHaveBeenCalledWith(record.source!.uri, false);
  expect(mockOperations).toContain(`prepare:${record.source!.uri}:350000`);
  expect(mockCopyErrors).toEqual([]);
  expect(mockFiles.get(record.source!.uri)).toBe(350000);
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
});

test('concurrent attaches of the same selection share one retained file and upload', async () => {
  const ensure = jest.fn(async () => 'set-log');
  const results = await Promise.allSettled([
    videoUploadManager.attach(id, source, ensure),
    videoUploadManager.attach(id, { ...source }, ensure),
  ]);
  expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
  expect(mockCopyErrors).toEqual([]);
  expect([...mockFiles.keys()].filter((uri) => uri.startsWith('file:///documents/training-videos/'))).toHaveLength(1);
  expect(mockOperations.filter((operation) => operation.startsWith('copy:'))).toEqual([`copy:${source.uri}`]);
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
});


test('a rejected native copy is caught as VideoNativeError without deleting the picker source or publishing a phantom record', async () => {
  mockCopyFailure = new Error('Native copy rejected');
  await expect(videoUploadManager.attach(id, source, async () => 'set-log')).rejects.toBeInstanceOf(VideoNativeError);
  expect(mockFiles.get(source.uri)).toBe(350000);
  expect(useVideoUploadStore.getState().records['student:set']).toBeUndefined();
});

test.each(['Set log unavailable', 'Invalid set input'])(
  '%s fails deterministically with readable attachment copy and keeps the source for retry',
  async (message) => {
    await videoUploadManager.attach(id, source, async () => { throw new Error(message); });
    const record = useVideoUploadStore.getState().records['student:set'];
    expect(record.status).toBe('failed');
    expect(record.retry?.failure).toBe('deterministic');
    expect(record.errorMessage).toBe('The log was not saved. Try again. Your entries remain on this page.');
    expect(mockFiles.get(record.source!.uri)).toBe(350000);
    expect(mockReadMetadata).not.toHaveBeenCalled();
    await videoUploadManager.retry(id, async () => 'set-log');
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  },
);


test('a native part deletion failure is deterministic and keeps the prepared video for retry', async () => {
  mockDeleteFailure = 'video-parts';
  await videoUploadManager.attach(id, source, async () => 'set-log');
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.retry?.failure).toBe('deterministic');
  expect(record.status).toBe('failed');
  expect(mockFiles.get(record.localUri!)).toBe(350000);
});

test('a picker deletion failure returns VideoNativeError and keeps the original selection', async () => {
  mockDeleteFailure = 'ImagePicker';
  await expect(videoUploadManager.attach(id, source, async () => 'set-log')).rejects.toBeInstanceOf(VideoNativeError);
  expect(mockFiles.get(source.uri)).toBe(350000);
  expect([...mockFiles.keys()]).toEqual([source.uri]);
});


test('startup during an asynchronous retain cannot reclaim the not-yet-published copy', async () => {
  let dispose: (() => void) | undefined;
  mockOnCopied = () => { dispose = videoUploadManager.start(id.studentId); };
  try {
    await videoUploadManager.attach(id, source, async () => 'set-log');
    const record = useVideoUploadStore.getState().records['student:set'];
    expect(record.status).toBe('uploaded');
    expect(mockFiles.get(record.localUri!)).toBe(350000);
  } finally {
    dispose?.();
  }
});

test('transcode output is retained before its cache file and old source are reclaimed', async () => {
  mockNeedsTranscode = true;
  await videoUploadManager.attach(id, source, async () => 'set-log');
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.status).toBe('uploaded');
  expect(record.localUri).toMatch(/^file:\/\/\/documents\/training-videos\//);
  expect([...mockFiles.entries()]).toEqual([[record.localUri, 200000]]);
  expect(mockOperations.filter((operation) => operation.startsWith('copy:'))).toEqual([
    `copy:${source.uri}`,
    'copy:file:///cache/11111111-1111-4111-8111-111111111111.mp4',
  ]);
});


test('a late startup hydration cannot roll the retained source back to a stale picker URI', async () => {
  let releaseHydration!: (value: string) => void;
  const staleRead = new Promise<string>((resolve) => { releaseHydration = resolve; });
  jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(() => staleRead);
  const hydration = useVideoUploadStore.getState().hydrate();
  let enteredEnsure!: () => void;
  let releaseLog!: (value: string) => void;
  const ensuring = new Promise<void>((resolve) => { enteredEnsure = resolve; });
  const log = new Promise<string>((resolve) => { releaseLog = resolve; });
  const attaching = videoUploadManager.attach(id, source, () => { enteredEnsure(); return log; });
  await ensuring;
  const retainedUri = useVideoUploadStore.getState().records['student:set'].source!.uri;
  try {
    releaseHydration(JSON.stringify({ version: 1, records: {
      'student:set': { ...EMPTY_VIDEO_UPLOAD, status: 'pending', source },
    } }));
    await hydration;
    expect(useVideoUploadStore.getState().records['student:set'].source!.uri).toBe(retainedUri);
    expect(mockFiles.get(retainedUri)).toBe(350000);
  } finally {
    releaseLog('set-log');
    await attaching;
  }
  expect(mockOperations.filter((operation) => operation.startsWith('copy:'))).toEqual([`copy:${source.uri}`]);
});

test('an ensureSetLog transport failure still uses network backoff', async () => {
  await videoUploadManager.attach(id, source, async () => { throw new TypeError('Network request failed'); });
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'waiting', retry: { failure: 'network' }, errorMessage: 'Network request failed',
  });
});

test('cancelling a video awaiting its offline set releases the job and permits replacement', async () => {
  const waiting = videoUploadManager.attach(id, source, () => new Promise(() => {}));
  for (let tick = 0; tick < 100; tick++) await Promise.resolve();
  await videoUploadManager.cancel(id);
  await waiting;
  expect(useVideoUploadStore.getState().records['student:set']?.status ?? 'none').toBe('none');
  mockFiles.set(source.uri, 350000);
  await videoUploadManager.attach(id, source, async () => 'set-log');
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
});

test('retry now interrupts backoff and delivers the same set without waiting for its timer', async () => {
  mockUploadAsync.mockRejectedValueOnce(new TypeError('offline'));
  await videoUploadManager.attach(id, source, async () => 'set-log');
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('waiting');
  await videoUploadManager.retry(id, async () => 'set-log');
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ status: 'uploaded', setLogId: 'set-log' });
});

test('a missing prepared file remains retryable and a Photos replacement attaches to the original set', async () => {
  mockUploadAsync.mockRejectedValueOnce(new TypeError('offline'));
  await videoUploadManager.attach(id, source, async () => 'original-log');
  const failed = useVideoUploadStore.getState().records['student:set'];
  mockFiles.delete(failed.localUri!);
  await videoUploadManager.retry(id);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ status: 'failed', setLogId: 'original-log' });
  expect(videoUploadManager.needsReselection(id)).toBe(true);
  mockFiles.set(source.uri, 350000);
  await videoUploadManager.replaceMissing(id, source);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ status: 'uploaded', setLogId: 'original-log' });
});

test('cold start after an upgrade preserves yesterday\'s failed file over 500 MiB and its retry identity', async () => {
  const uri = 'file:///documents/training-videos/old.mp4';
  const sizeBytes = 600 * 1024 * 1024;
  mockFiles.set(uri, sizeBytes);
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 1, records: {
    'student:set': { ...EMPTY_VIDEO_UPLOAD, status: 'failed', createdAt: Date.now() - 86400000,
      prepared: true, localUri: uri, sizeBytes, setLogId: 'old-log' },
  } }));
  const dispose = videoUploadManager.start('student');
  try {
    for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(mockFiles.get(uri)).toBe(sizeBytes);
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ status: 'failed', localUri: uri, setLogId: 'old-log' });
  } finally { dispose(); }
});


test('replacement deletion failure retains the new video and retries the same set after restart', async () => {
  await videoUploadManager.attach(id, source, async () => 'original-log');
  mockFiles.set(source.uri, 400000);
  jest.mocked(uploadsRepository.remove).mockRejectedValueOnce(new TypeError('offline'));
  await expect(videoUploadManager.attach(id, source, async () => 'original-log')).resolves.toBeUndefined();
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.status).toBe('waiting');
  expect(mockFiles.get(record.source!.uri)).toBe(400000);
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await videoUploadManager.retry(id);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ status: 'uploaded', setLogId: 'original-log' });
});


test.each(['retry', 'replaceMissing'] as const)('%s waits for the restored offline set receipt before uploading', async action => {
  useSessionStore.setState({ user: { id: 'student', phone: '', role: 'coached_student', created_at: '2026-11-05T12:00:00Z' } });
  let finish!: (value: { id: string; logged_at: string }) => void;
  jest.spyOn(setsRepository, 'upsert').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const request = { exercise_id: '10000000-0000-4000-8000-000000000001', plan_day_id: '10000000-0000-4000-8000-000000000002', set_index: 0, weight_kg: '80', reps: 5, completed: true, logged_date: '2026-11-05' };
  const { queue } = accountSetSync('student');
  await queue.ready;
  await queue.enqueue({ stableSetId: 'set', dayId: 'day', exerciseId: 'squat', loggedDate: '2026-11-05', request });
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 1, records: {
    'student:set': { ...EMPTY_VIDEO_UPLOAD, status: 'failed', logRequest: request, source: action === 'retry' ? source : null },
  } }));
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(useVideoUploadStore.getState().records['student:set']?.status).toBe('failed');
  jest.mocked(uploadsRepository.initiate).mockClear();
  const uploading = action === 'retry' ? videoUploadManager.retry(id) : videoUploadManager.replaceMissing(id, source);
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(uploadsRepository.initiate).not.toHaveBeenCalled();
  finish({ id: 'restored-receipt', logged_at: '2026-11-05T12:00:00Z' });
  try {
    await uploading;
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ status: 'uploaded', setLogId: 'restored-receipt' });
    expect(setsRepository.upsert).toHaveBeenCalledTimes(1);
  } finally { useSessionStore.setState({ user: null }); }
});


test.each(['success', 'copy failure', 'cancel', 'new video'])('a replacement copy blocks completion without overwriting the delivered source until %s', async outcome => {
  const complete = jest.spyOn(plansRepository, 'completeDay').mockResolvedValue({} as never);
  useSessionStore.setState({ user: { id: 'student', phone: '', role: 'coached_student', created_at: '2026-11-05T00:00:00Z' } });
  const { gate } = accountSetSync('student'); await gate.ready;
  const original = { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded' as const, localUri: 'file:///documents/original.mp4', setLogId: 'old-log', attachmentId: 'old' };
  useVideoUploadStore.setState({ hydrated: true, records: { ...(outcome === 'new video' ? {} : { 'student:set': original }),
    'student:other': { ...EMPTY_VIDEO_UPLOAD, status: 'uploading', setLogId: 'other-log' } } });
  await gate.arm('day', { heldAt: Date.now(), sets: [{ stableSetId: 'other' }, ...(outcome === 'new video' ? [] : [{ stableSetId: 'set' }])], exerciseIds: ['exercise'] }); await gate.release('day');
  let release!: () => void;
  mockCopyWait = new Promise(resolve => { release = resolve; });
  if (outcome === 'copy failure') mockCopyFailure = new Error('Copy rejected');
  const attaching = videoUploadManager.attach(id, source, async () => 'old-log', () => ({ plan_exercise_id: 'exercise', set_index: 0, weight_kg: '80', reps: 5, completed: true })).catch(error => error);
  await new Promise(resolve => setTimeout(resolve, 10));
  useVideoUploadStore.getState().dispatch('student', 'other', { type: 'succeeded', attachmentId: 'other' });
  for (let i = 0; i < 150; i++) await Promise.resolve();
  expect(useVideoUploadStore.getState().records['student:set']).toBe(outcome === 'new video' ? undefined : original);
  const prematureCompletions = complete.mock.calls.length;
  const cancellation = outcome === 'cancel' ? videoUploadManager.cancel(id) : Promise.resolve();
  release(); await attaching; await cancellation;
  for (let i = 0; i < 150; i++) await Promise.resolve();
  expect(prematureCompletions).toBe(0);
  expect(complete).toHaveBeenCalledTimes(1);
  expect(useVideoUploadStore.getState().records['student:set']?.status ?? 'none').toBe(outcome === 'cancel' ? 'none' : 'uploaded');
});


test('upload lifecycle emits the backend stage/context contract', async () => {
  const { track } = jest.requireMock<typeof import('@/analytics')>('@/analytics');
  jest.mocked(track).mockClear();
  await videoUploadManager.attach(id, source, async () => 'set-log');
  expect(track).toHaveBeenCalledWith('media_upload', { stage: 'started', context: 'set_log' });
  expect(track).toHaveBeenCalledWith('media_upload', { stage: 'succeeded', context: 'set_log' });
});


test('a retry whose retained file disappeared sends a source-file diagnostic', async () => {
  const events: { name: string; props: Record<string, unknown> }[] = [];
  await AsyncStorage.setItem(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  await configure({ accessTokenProvider: async () => 'test-token', fetch: async (_url, request) => {
    if (request?.method === 'POST') events.push(...JSON.parse(String(request.body)).events);
    return { status: request?.method === 'POST' ? 204 : 200,
      json: async () => ({ enabled: true, sample_rate: 1 }) } as Response;
  } });
  mockUploadAsync.mockRejectedValueOnce(new TypeError('offline'));
  await videoUploadManager.attach(id, source, async () => 'original-log');
  await flushNow();
  mockFiles.delete(useVideoUploadStore.getState().records['student:set'].localUri!);
  await videoUploadManager.retry(id);
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('failed');
  await flushNow();
  expect(events.filter(event => event.name === 'client_error')).toEqual([expect.objectContaining({ name: 'client_error', props: {
    domain: 'network', code: 'video.upload.part_offline', screen: 'today_workout',
  } }), expect.objectContaining({ name: 'client_error', props: {
    domain: 'persistence', code: 'video.source_file.SOURCE_UNAVAILABLE', screen: 'today_workout',
  } })]);
});


test.each([
  { width: 1280, height: 720, bitrate: 2750000, audio: { codec: 'audio/mp4a-latm', bitrate: 96000 } },
  { width: 720, height: 1280, bitrate: 2750000, audio: { codec: 'audio/mp4a-latm', bitrate: 128000 } },
  { width: 640, height: 480, bitrate: 700000, audio: null },
  // An export whose unsupported source audio was dropped remains eligible.
  { width: 1280, height: 720, bitrate: 2750000, audio: null },
])('an upload-compatible album export bypasses compression: %j', async tracks => {
  const exported = { ...source, uri: 'file:///cache/training-trim-export.mp4', ...tracks };
  mockFiles.set(exported.uri, 350000);
  mockReadTracks.mockResolvedValueOnce({ codec: 'video/avc', ...tracks });
  await videoUploadManager.attach(id, exported, async () => 'set-log');
  expect(Compressor.Video.compress).not.toHaveBeenCalled();
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record).toMatchObject({ status: 'uploaded', prepared: true, sizeBytes: 350000 });
  expect(mockFiles.get(record.localUri!)).toBe(350000);
});

test('an album export above the passthrough bitrate is compressed and uploaded without a diagnostic', async () => {
  const events: { name: string; props: Record<string, unknown> }[] = [];
  await AsyncStorage.setItem(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  await configure({ accessTokenProvider: async () => 'test-token', fetch: async (_url, request) => {
    if (request?.method === 'POST') events.push(...JSON.parse(String(request.body)).events);
    return { status: request?.method === 'POST' ? 204 : 200,
      json: async () => ({ enabled: true, sample_rate: 1 }) } as Response;
  } });
  const exported = { ...source, uri: 'file:///cache/training-trim-export.mp4' };
  mockFiles.set(exported.uri, 2000000);
  mockReadTracks.mockResolvedValueOnce({ codec: 'video/avc', width: 1280, height: 720, bitrate: 4000000, audio: null });
  const plan_exercise_id='10000000-0000-4000-8000-000000000003';
  await videoUploadManager.attach(id, exported, async () => 'set-log',()=>({plan_exercise_id,set_index:1,weight_kg:'80',reps:5,completed:true}));
  expect(Compressor.Video.compress).toHaveBeenCalledTimes(1);
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record).toMatchObject({ status: 'uploaded', prepared: true, sizeBytes: 200000 });
  expect(mockFiles.get(record.localUri!)).toBe(200000);
  await flushNow();
  expect(events.filter(event => event.name === 'client_error')).toEqual([]);
  const delivery = events.filter(event => event.props.action === 'delivery');
  expect(delivery.map(event => event.props.stage)).toEqual(['confirm','linked']);
  expect(delivery[0].props).toMatchObject({plan_exercise_id,set_index:1});
  expect(delivery[0].props.send_id).toEqual(delivery[1].props.send_id);
});

test('an album export inspection failure sends only its symbolic code and keeps the retained file', async () => {
  const events: { name: string; props: Record<string, unknown> }[] = [];
  await AsyncStorage.setItem(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  await configure({ accessTokenProvider: async () => 'test-token', fetch: async (_url, request) => {
    if (request?.method === 'POST') events.push(...JSON.parse(String(request.body)).events);
    return { status: request?.method === 'POST' ? 204 : 200,
      json: async () => ({ enabled: true, sample_rate: 1 }) } as Response;
  } });
  const exported = { ...source, uri: 'file:///cache/training-trim-private.mp4' };
  mockFiles.set(exported.uri, 350000);
  mockReadTracks.mockRejectedValueOnce({ code: 'ERR_TRACKS', message: 'content://private.mp4?token=secret', stack: 'private stack' });
  await videoUploadManager.attach(id, exported, async () => 'set-log');
  await flushNow();
  expect(events.filter(event => event.name === 'client_error')).toEqual([expect.objectContaining({ name: 'client_error', props: {
    domain: 'decode', code: 'video.tracks.ERR_TRACKS', screen: 'today_workout',
  } })]);
  expect(JSON.stringify(events)).not.toMatch(/file:|content:|private|secret|stack/);
  expect(Compressor.Video.compress).not.toHaveBeenCalled();
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.status).toBe('failed');
  expect(mockFiles.get(record.source!.uri)).toBe(350000);
});

test.each(['success', 'failure'])('gallery starts after the actual compressor settles on %s', async outcome => {
  mockNeedsTranscode = true;
  let started!: () => void;
  const encoding = new Promise<void>(resolve => { started = resolve; });
  let finish!: (value: string) => void;
  let fail!: (error: Error) => void;
  jest.mocked(Compressor.Video.compress).mockImplementationOnce(() => {
    started();
    return new Promise<string>((resolve, reject) => { finish = resolve; fail = reject; });
  });
  const burn = jest.fn(async () => true);
  const saved = startRecordingSave(source.uri, 'badge', async preparation => {
    await preparation;
    return videoTranscodes.enqueue(burn);
  });
  const attached = videoUploadManager.attach(id, source, async () => 'set-log');
  await encoding;
  expect(burn).not.toHaveBeenCalled();
  if (outcome === 'success') {
    const compressed = 'file:///cache/11111111-1111-4111-8111-111111111111.mp4';
    mockFiles.set(compressed, 200_000);
    finish(compressed);
  } else fail(new Error('encoder failed'));
  await Promise.all([attached, saved]);
  expect(burn).toHaveBeenCalledTimes(1);
});

test('a truncated prepared file can be reselected and delivered to its original set', async () => {
  mockUploadAsync.mockRejectedValueOnce(new TypeError('offline'));
  await videoUploadManager.attach(id, source, async () => 'original-log');
  const failed = useVideoUploadStore.getState().records['student:set'];
  mockFiles.set(failed.localUri!, 1024);
  mockUploadAsync.mockClear();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(videoUploadManager.needsReselection(id)).toBe(true);
  await videoUploadManager.retryAll('student', ['set']);
  expect(mockUploadAsync).not.toHaveBeenCalled();
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('failed');
  mockFiles.set(source.uri, 350000);
  await videoUploadManager.replaceMissing(id, source);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'uploaded', setLogId: 'original-log', sizeBytes: 350000,
  });
});

test.each(['UPLOAD_SIZE_MISMATCH', 'UPLOAD_INVALID_STATE'] as const)(
  'retries a confirmed failed multipart session from disk with fresh parts (%s)', async code => {
    mockUploadAsync.mockRejectedValueOnce(new TypeError('offline'));
    await videoUploadManager.attach(id, source, async () => 'original-log');
    resetVideoUploadStoreForTests();
    await useVideoUploadStore.getState().hydrate();
    jest.mocked(uploadsRepository.complete).mockRejectedValueOnce(new ApiError('backend', code, {
      status: 409, code, envelope: { error: code, status: 'failed' },
    }));
    jest.mocked(uploadsRepository.initiate).mockClear().mockResolvedValueOnce({
      attachment_id: 'replacement', upload_id: 'upload-2',
      part_urls: [{ part_number: 1, url: 'https://upload.test/new-part' }],
    });
    jest.mocked(uploadsRepository.complete).mockResolvedValueOnce({ id: 'replacement' } as Awaited<ReturnType<typeof uploadsRepository.complete>>);
    mockUploadAsync.mockClear();
    await videoUploadManager.retry(id);
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
      status: 'uploaded', attachmentId: 'replacement', setLogId: 'original-log',
    });
    expect(uploadsRepository.initiate).toHaveBeenCalledTimes(1);
    expect(mockUploadAsync).toHaveBeenCalledTimes(2);
  },
);

test('finishes acknowledged remote parts before asking to replace a truncated local file', async () => {
  const uri = 'file:///documents/training-videos/old.mp4';
  mockFiles.set(uri, 1);
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 1, records: {
    'student:set': { ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: 'original-log',
      prepared: true, localUri: uri, sizeBytes: 350000, attachmentId: 'attachment',
      session: { attachment_id: 'attachment', upload_id: 'upload', part_urls: [{part_number: 1, url: 'https://upload.test/1'}] },
      parts: [{part_number: 1, etag: 'etag'}] },
  } }));
  await useVideoUploadStore.getState().hydrate();
  expect(videoUploadManager.needsReselection(id)).toBe(false);
  mockUploadAsync.mockClear();
  await videoUploadManager.retry(id);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'uploaded', setLogId: 'original-log',
  });
  expect(mockUploadAsync).not.toHaveBeenCalled();
  expect(mockFiles.has(uri)).toBe(false);
});

async function enableDiagnostics() {
  await AsyncStorage.setItem(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  await configure({ fetch: async () => ({status:200,json:async()=>({enabled:true,sample_rate:1})} as Response) });
}
test('pre-consent upload recovery cannot write diagnostic events into the business record',async()=>{
  await useVideoUploadStore.getState().hydrate();
  useVideoUploadStore.setState({lastWeakAt:{student:Date.now()}});
  await videoUploadManager.attach(id, source, async () => 'set-log');
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.reportedCodes ?? []).toEqual([]);
  expect(record.delivery).toBeUndefined();
});
test('complete retries ambiguous 400s with the same ETags across hydration; 503 does not spend a retry', async () => {
  await enableDiagnostics();
  const complete = jest.mocked(uploadsRepository.complete);
  const mismatch = new ApiError('backend', 'invalid parts', {
    status: 400,
    code: 'UPLOAD_INVALID_PARTS',
  });
  complete
    .mockClear()
    .mockRejectedValueOnce(mismatch)
    .mockRejectedValueOnce(new ApiError('backend', 'upstream unavailable', { status: 503 }))
    .mockRejectedValueOnce(mismatch)
    .mockRejectedValueOnce(mismatch)
    .mockRejectedValueOnce(mismatch);
  const initiate = jest.mocked(uploadsRepository.initiate);
  initiate.mockClear();
  mockUploadAsync.mockClear();
  await videoUploadManager.attach(id, source, async () => 'set-log');
  const state = () => useVideoUploadStore.getState().records['student:set'];
  const old = state().session!;
  expect(state()).toMatchObject({
    invalidPartsCount: 1,
    session: old,
    parts: [{ part_number: 1, etag: 'etag' }],
  });
  // Start the account with a virtual clock, after the old process has exited.
  resetVideoUploadStoreForTests();
  jest.useFakeTimers({ now: Date.now() + 60_000 });
  const dispose = videoUploadManager.start('student');
  try {
    await jest.advanceTimersByTimeAsync(0);
    expect(complete).toHaveBeenCalledTimes(2);
    expect(state()).toMatchObject({ session: old, invalidPartsCount: 1, status: 'waiting' });
    for (const [delay, count] of [
      [60000, 2],
      [120000, 3],
    ]) {
      await jest.advanceTimersByTimeAsync(delay);
      expect(state()).toMatchObject({
        session: old,
        invalidPartsCount: count,
        retry: { failureCount: count },
      });
    }
    expect(initiate).toHaveBeenCalledTimes(1);
    expect(mockUploadAsync).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(300000);
    expect(state()).toMatchObject({ status: 'uploaded', restarts: 0, session: null });
    expect(initiate).toHaveBeenCalledTimes(2);
    expect(mockUploadAsync).toHaveBeenCalledTimes(2);
    expect(
      state().reportedCodes?.filter((code) => code === 'video.upload.complete_http400'),
    ).toHaveLength(1);
  } finally {
    dispose();
    jest.useRealTimers();
  }
});

test('three replacement sessions may self-heal; the fourth expired upload requires action', async () => {
  mockUploadAsync.mockClear();
  const expired = { status: 403, headers: { ETag: '' }, body: '' };
  for (let attempt = 0; attempt < 4; attempt++) mockUploadAsync.mockResolvedValueOnce(expired);
  const initiate = jest.mocked(uploadsRepository.initiate).mockClear();
  await videoUploadManager.attach(id, source, async () => 'set-log');
  expect(initiate).toHaveBeenCalledTimes(4);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'failed',
    restarts: 3,
  });
});

test('confirmed parts break the restart streak across four expired sessions', async () => {
  mockFiles.set(source.uri, 6 * 1024 * 1024);
  const initiate = jest.mocked(uploadsRepository.initiate).mockClear();
  const accepted = { status: 200, headers: { ETag: 'confirmed' }, body: '' };
  const expired = { status: 403, headers: { ETag: '' }, body: '' };
  for (let session = 0; session < 4; session++) {
    mockUploadAsync.mockResolvedValueOnce(accepted).mockResolvedValueOnce(expired);
  }
  await initiate.withImplementation(async () => ({
    attachment_id: 'attachment-' + initiate.mock.calls.length,
    upload_id: 'upload-' + initiate.mock.calls.length,
    part_urls: [1, 2].map(part_number => ({ part_number, url: 'https://upload.test/' + part_number })),
  }), async () => {
    await videoUploadManager.attach(id, source, async () => 'set-log');
  });
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'uploaded', restarts: 0,
  });
  expect(initiate).toHaveBeenCalledTimes(5);
});

test('on restart abort retries until confirmed even when no videos remain', async () => {
  await enableDiagnostics();
  const abort = jest
    .mocked(uploadsRepository.abort)
    .mockClear()
    .mockRejectedValueOnce(new ApiError('backend', 'unavailable', { status: 503 }));
  const store = useVideoUploadStore.getState();
  store.dispatch(id.studentId, id.stableSetId, {
    type: 'uploadSession',
    session: { attachment_id: 'retired', upload_id: 'old', part_urls: [] },
  });
  store.dispatch(id.studentId, id.stableSetId, { type: 'sessionExpired' });
  store.dispatch(id.studentId, id.stableSetId, { type: 'remove' });
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  jest.useFakeTimers();
  const dispose = videoUploadManager.start(id.studentId);
  try {
    await jest.advanceTimersByTimeAsync(0);
    expect(useVideoUploadStore.getState().abandoned.retired.reportedCodes).toContain(
      'video.upload.abort_http503',
    );
    await jest.advanceTimersByTimeAsync(60000);
    expect(abort.mock.calls).toEqual([['retired'], ['retired']]);
    expect(useVideoUploadStore.getState().abandoned).toEqual({});
    await flushVideoUploads();
    resetVideoUploadStoreForTests();
    await useVideoUploadStore.getState().hydrate();
    expect(useVideoUploadStore.getState().abandoned).toEqual({});
  } finally {
    dispose();
    jest.useRealTimers();
  }
});

test('quota backoff clears the abandoned session and resumes a new upload', async () => {
  await enableDiagnostics();
  const abort = jest.mocked(uploadsRepository.abort).mockClear();
  const initiate = jest
    .mocked(uploadsRepository.initiate)
    .mockClear()
    .mockRejectedValueOnce(new ApiError('backend', 'quota', { status: 429 }));
  await videoUploadManager.attach(id, source, async () => 'log');
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'waiting',
    reportedCodes: ['video.upload.initiate_http429'],
  });
  const store = useVideoUploadStore.getState();
  store.dispatch('student', 'old', {
    type: 'uploadSession',
    session: { attachment_id: 'abandoned', upload_id: 'old', part_urls: [] },
  });
  store.dispatch('student', 'old', { type: 'sessionExpired' });
  store.dispatch('student', 'old', { type: 'remove' });
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  const dispose = videoUploadManager.start('student');
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(abort).toHaveBeenCalledWith('abandoned');
    expect(abort.mock.invocationCallOrder[0]).toBeLessThan(initiate.mock.invocationCallOrder[1]);
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  } finally {
    dispose();
  }
});

test.each(['low', 'failed', 'unavailable'] as const)(
  'a new video inherits weak network and delivers after low export outcome %s',
  async (outcome) => {
    await enableDiagnostics();
    await useVideoUploadStore.getState().hydrate();
    useVideoUploadStore.setState({ lastWeakAt: { student: Date.now() - 599000 } });
    const tracks = {
      codec: 'video/avc',
      width: 720,
      height: 1280,
      bitrate: 2750000,
      audio: { codec: 'audio/mp4a-latm', bitrate: 96000, channels: 2 },
    };
    mockReadTracks.mockResolvedValueOnce(tracks).mockResolvedValueOnce(tracks);
    mockSampleRate.mockReset().mockResolvedValueOnce(60);
    mockLowExport.mockClear();
    if (outcome === 'failed') mockLowExport.mockRejectedValueOnce(new Error('encoder failed'));
    else {
      mockSampleRate.mockResolvedValueOnce(outcome === 'unavailable' ? 60 : 30);
      if (outcome === 'low')
        mockReadTracks.mockResolvedValueOnce({
          ...tracks,
          bitrate: 1200000,
          audio: { ...tracks.audio, channels: 1, bitrate: 64000 },
        });
    }
    await videoUploadManager.attach(id, source, async () => 'log');
    const record = useVideoUploadStore.getState().records['student:set'];
    expect(record.status).toBe('uploaded');
    expect(mockStripLocation).toHaveBeenCalledTimes(1);
    expect(mockStripLocation).toHaveBeenCalledWith(outcome === 'low' ? record.lowFile!.uri : record.localUri, false);
    expect(mockLowExport).toHaveBeenCalledWith(
      record.localUri,
      expect.any(String),
      60,
      1200000,
      64000,
      2,
    );
    expect(mockFiles.has(record.localUri!)).toBe(true);
    expect(record.reportedCodes).toContain(
      outcome === 'low' ? 'video.upload.tier_low' : `video.upload.tier_low_${outcome}`,
    );
    expect(jest.mocked(uploadsRepository.initiate)).toHaveBeenLastCalledWith(
      expect.objectContaining({ size_bytes: outcome === 'low' ? 175000 : 350000 }),
    );
    if (outcome === 'low') expect(mockFiles.has(record.lowFile!.uri)).toBe(true);
    else expect(record.lowFile).toBeUndefined();
  },
);

test('removal after a lost completion reply deletes the remote attachment even if it is already ready', async () => {
  jest.mocked(uploadsRepository.complete).mockRejectedValueOnce(new TypeError('offline'));
  await videoUploadManager.attach(id, source, async () => 'log');
  const before = useVideoUploadStore.getState().records['student:set'];
  expect(before.parts).toHaveLength(1);
  await videoUploadManager.remove(id);
  expect(useVideoUploadStore.getState().abandoned[before.attachmentId!]).toMatchObject({
    remove: true,
  });
  const dispose = videoUploadManager.start('student');
  try {
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(uploadsRepository.remove).toHaveBeenCalledWith(before.attachmentId!);
    expect(useVideoUploadStore.getState().abandoned).toEqual({});
  } finally {
    dispose();
  }
});

test('cancelling a queued low export does not wait for another recording to finish', async () => {
  let release!: () => void;
  const blocker = videoTranscodes.enqueue(() => new Promise<void>(done => { release = done; }));
  await Promise.resolve();
  const controller = new AbortController();
  let cancelled = false;
  const low = prepareLowVideo(source.uri, controller.signal).catch(() => { cancelled = true; });
  controller.abort();
  try {
    for (let tick = 0; tick < 10; tick++) await Promise.resolve();
    expect(cancelled).toBe(true);
  } finally { release(); await Promise.all([blocker, low]); }
});

test('a stalled low rendition cancels and delivers the retained normal video', async () => {
  await enableDiagnostics();
  jest.useFakeTimers();
  try {
    await useVideoUploadStore.getState().hydrate();
    useVideoUploadStore.setState({ lastWeakAt: { student: Date.now() } });
    const tracks = { codec: 'video/avc', width: 720, height: 1280, bitrate: 2750000, audio: null };
    mockReadTracks.mockResolvedValueOnce(tracks).mockResolvedValueOnce(tracks);
    mockSampleRate.mockReset().mockResolvedValueOnce(60);
    mockLowExport.mockImplementationOnce(() => new Promise(() => {}));
    const attaching = videoUploadManager.attach(id, source, async () => 'log');
    await jest.advanceTimersByTimeAsync(121_000);
    const record = useVideoUploadStore.getState().records['student:set'];
    expect(record.status).toBe('uploaded');
    expect(record.reportedCodes).toContain('video.upload.tier_low_failed');
    expect(mockFiles.has(record.localUri!)).toBe(true);
    await attaching;
  } finally { jest.useRealTimers(); }
});

test('startup skips a broken upload, preserves its only copy, and accepts a new attachment', async () => {
  const oldFile = 'file:///documents/training-videos/broken.mp4';
  mockFiles.set(oldFile, 321);
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 2, records: {
    'other:set': { localUri: oldFile, status: 'unrecognized' },
  } }));
  const dispose = videoUploadManager.start(id.studentId);
  try {
    for (let i = 0; i < 80; i++) await Promise.resolve();
    expect(mockFiles.get(oldFile)).toBe(321);
    expect(useVideoUploadStore.getState().records['other:set']).toBeUndefined();
    await videoUploadManager.attach(id, source, async () => 'new-log');
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
    expect(mockFiles.get(oldFile)).toBe(321);
  } finally { dispose(); }
});

test('136R2 a queued deletion of A cannot stop or remove its replacement B', async () => {
  const original = { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded' as const, createdAt: 1, attachmentId: 'old', setLogId: 'log' };
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:set': original } });
  let release!: () => void;
  mockCopyWait = new Promise(resolve => { release = resolve; });
  const attaching = videoUploadManager.attach(id, source, async () => 'log');
  const deletion = videoUploadManager.remove(id, original);
  release();
  const [, result] = await Promise.allSettled([attaching, deletion]);
  expect(result.status).toBe('rejected');
  const current = useVideoUploadStore.getState().records['student:set'];
  expect(current.status).toBe('uploaded');
  expect(mockFiles.get(current.localUri!)).toBe(350000);
});

test('136R3 a stale delete cannot remove a replacement picked in the same millisecond', async () => {
  const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    await videoUploadManager.attach(id, source, async () => 'log');
    const original = useVideoUploadStore.getState().records['student:set'];
    mockFiles.set('file:///second.mp4', 350000);
    await videoUploadManager.attach(id, { ...source, uri: 'file:///second.mp4' }, async () => 'log');
    const replacement = useVideoUploadStore.getState().records['student:set'];
    expect(replacement.createdAt).not.toBe(original.createdAt);
    jest.mocked(uploadsRepository.remove).mockClear();
    await expect(videoUploadManager.remove(id, original)).rejects.toThrow();
    expect(uploadsRepository.remove).not.toHaveBeenCalled();
    expect(useVideoUploadStore.getState().records['student:set']).toBe(replacement);
  } finally { now.mockRestore(); }
});

test('136R3 a replacement keeps its real time after the phone clock was ahead', async () => {
  const tomorrow = Date.now() + 86400000;
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:set': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', createdAt: tomorrow, attachmentId: 'old', setLogId: 'log' } } });
  await videoUploadManager.attach(id, source, async () => 'log');
  expect(useVideoUploadStore.getState().records['student:set'].createdAt).toBeLessThan(tomorrow);
});

test('136R3 deleting while the server opens the upload still removes the video', async () => {
  let open!: () => void;
  const session = { attachment_id: 'late', upload_id: 'upload', part_urls: [{ part_number: 1, url: 'https://part.test/1' }] };
  const started = new Promise<void>(resolve => {
    jest.mocked(uploadsRepository.initiate).mockImplementationOnce(() => { resolve(); return new Promise(done => { open = () => done(session); }); });
  });
  const attaching = videoUploadManager.attach(id, source, async () => 'log');
  await started;
  const deletion = videoUploadManager.remove(id, useVideoUploadStore.getState().records['student:set']);
  // The session is still saved after the cancel, so the record gains an attachment id.
  open();
  await Promise.all([attaching, deletion]);
  expect(useVideoUploadStore.getState().records['student:set']).toBeUndefined();
});

test('136R3 retiring the local copy during a confirmed delete does not bring the video back', async () => {
  await videoUploadManager.attach(id, source, async () => 'log');
  const delivered = useVideoUploadStore.getState().records['student:set'];
  expect(delivered.status).toBe('uploaded');
  jest.mocked(uploadsRepository.remove).mockImplementationOnce(async () => {
    useVideoUploadStore.getState().dispatch('student', 'set', { type: 'localCleared' });
  });
  await videoUploadManager.remove(id, delivered);
  expect(useVideoUploadStore.getState().records['student:set']).toBeUndefined();
});

jest.mock('../../constants', () => ({ ...jest.requireActual<object>('../../constants'), VBT_ENABLED: false }));
const flags = jest.requireMock<{ VBT_ENABLED: boolean }>('../../constants');
afterEach(async () => { await flushSpeedOriginals(); flags.VBT_ENABLED = false; });

const filmed = 'file:///cache/filmed.mp4';
const speedOriginal = { original: { uri: filmed, startSeconds: 1, endSeconds: 3 } };
/** Hold the second copy, the optional original, after the upload copy has landed. */
function holdOriginalCopy() {
  let release!: () => void;
  let reached!: () => void;
  const waiting = new Promise<void>(resolve => { reached = resolve; });
  mockFiles.set(filmed, 900000);
  mockOnCopied = () => {
    mockOnCopied = undefined;
    mockCopyWait = new Promise(resolve => { release = resolve; });
    reached();
  };
  return { waiting, release: () => release() };
}
const settled = () => new Promise<void>(resolve => setImmediate(resolve));

async function attachWithSnapshotFault(fail: (record: VideoUploadRecord) => boolean, reload = true) {
  flags.VBT_ENABLED = true;
  mockFiles.set(filmed, 900000);
  mockUploadAsync.mockClear();
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  storage.mockImplementation(async (key, value) => {
    if (key.startsWith('training.video') && fail(JSON.parse(value).records['student:set'])) {
      throw new Error('snapshot write failed');
    }
    return write(key, value);
  });
  try {
    await videoUploadManager.attach(id, { ...source, speed: speedOriginal }, async () => 'set-log');
    await flushSpeedOriginals();
  } finally { storage.mockImplementation(write); }
  if (reload) {
    resetVideoUploadStoreForTests();
    await useVideoUploadStore.getState().hydrate();
    await flushSpeedOriginals();
  }
  return useVideoUploadStore.getState().records['student:set'];
}

test('145 delivered receipt retries on disk before releasing the upload copy, without another transfer', async () => {
  let uploadUri = '';
  const sizesAtReceipt: (number | undefined)[] = [];
  const record = await attachWithSnapshotFault(row => {
    if (row.localUri) uploadUri = row.localUri;
    if (row.status !== 'uploaded') return false;
    sizesAtReceipt.push(mockFiles.get(uploadUri));
    return sizesAtReceipt.length === 1;
  });
  expect(record).toMatchObject({ status: 'uploaded', attachmentId: 'attachment', retry: null });
  expect(sizesAtReceipt).toEqual([350000, 350000]);
  expect(mockFiles.has(uploadUri)).toBe(false);
  expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
  await videoUploadManager.retry(id);
  expect(videoUploadManager.needsReselection(id)).toBe(false);
  expect(mockUploadAsync).toHaveBeenCalledTimes(1);
});

test.each([1, Infinity])('145 a rejected pending original never blocks the formal snapshot (%s failures)', async failures => {
  let attempts = 0;
  const record = await attachWithSnapshotFault(row => !!row.pendingOriginal && ++attempts <= failures);
  expect(attempts).toBe(2);
  expect(record).toMatchObject({ status: 'uploaded', speedOriginal: { startSeconds: 1, endSeconds: 3 } });
  expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
  expect(mockUploadAsync).toHaveBeenCalledTimes(1);
});

test('145 a failed original snapshot retries while the upload source is durable and still delivers', async () => {
  const pendingSizes: (number | undefined)[] = [];
  const record = await attachWithSnapshotFault(row => {
    if (!row.speedOriginal || pendingSizes.length === 2) return false;
    const active = useVideoUploadStore.getState().records['student:set'];
    pendingSizes.push(mockFiles.get(active.source?.uri ?? active.localUri!));
    return pendingSizes.length === 1;
  });
  expect(pendingSizes).toEqual([350000, 350000]);
  expect(record).toMatchObject({ status: 'uploaded', speedOriginal: { startSeconds: 1, endSeconds: 3 } });
  expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
  expect(mockUploadAsync).toHaveBeenCalledTimes(1);
});

test.each(['original', 'receipt'])('145 concurrent upload flush survives a failed %s snapshot', async stage => {
  let concurrent: Promise<boolean> | undefined;
  const record = await attachWithSnapshotFault(row => {
    if (concurrent || !(stage === 'receipt' ? row.status === 'uploaded' : row.speedOriginal)) return false;
    concurrent = flushVideoUploads().then(() => true, () => false);
    return true;
  });
  expect(await concurrent).toBe(true);
  expect(record.status).toBe('uploaded');
});

test('145 repeatedly rejected original metadata preserves same-day measurement and a durable playable upload', async () => {
  const feedback = jest.spyOn(coachFeedback, 'android').mockImplementation(() => {});
  const live = await attachWithSnapshotFault(row => !!row.speedOriginal, false);
  expect(live.status).toBe('uploaded');
  expect(mockFiles.get(live.speedOriginal?.uri ?? '')).toBe(900000);
  expect(speedEntry('squat', false, { createdAt: live.createdAt, originalUri: live.speedOriginal?.uri })).toBe('measure');
  expect(feedback).toHaveBeenCalled();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await flushSpeedOriginals();
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.status).toBe('uploaded');
  expect(record.speedOriginal).toBeUndefined();
  expect(mockFiles.get(record.localUri!)).toBe(350000);
  expect(mockUploadAsync).toHaveBeenCalledTimes(1);
});

test('145 original registration recovers independently after both first attempts fail', async () => {
  jest.spyOn(coachFeedback, 'android').mockImplementation(() => {});
  let writes = 0;
  const record = await attachWithSnapshotFault(row => !!row.speedOriginal && ++writes <= 2);
  expect(record.status).toBe('uploaded');
  expect(mockFiles.get(record.speedOriginal?.uri ?? '')).toBe(900000);
  expect(mockUploadAsync).toHaveBeenCalledTimes(1);
});

test('145 one original copy rejection still allows same-day measurement after camera release', async () => {
  flags.VBT_ENABLED = true;
  mockFiles.set(filmed, 900000);
  mockRejectCopyOnce = filmed;
  mockOnCopied = () => { mockOnCopied = undefined; deleteLocalVideo(filmed); };
  mockUploadAsync.mockClear();
  await videoUploadManager.attach(id, { ...source, speed: speedOriginal }, async () => 'set-log');
  await flushSpeedOriginals();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await flushSpeedOriginals();
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.status).toBe('uploaded');
  expect(mockUploadAsync).toHaveBeenCalledTimes(1);
  expect(mockFiles.has(filmed)).toBe(false);
  expect(speedEntry('squat', false, { createdAt: record.createdAt, originalUri: record.speedOriginal?.uri })).toBe('measure');
  expect(record.speedOriginal).toMatchObject({ startSeconds: 1, endSeconds: 3 });
  expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
});

test.each([true, false])('145 restart during the second copy delivers with original available = %s', async available => {
  flags.VBT_ENABLED = true;
  const studentId = 'restart-' + available;
  const key = studentId + ':set';
  const original = 'file:///cache/training-trim-original.mp4';
  mockFiles.set(original, 900000);
  const request = { exercise_id: '10000000-0000-4000-8000-000000000001', plan_day_id: '10000000-0000-4000-8000-000000000002',
    set_index: 0, weight_kg: '80', reps: 5, completed: true, logged_date: '2026-12-29' };
  let release!: () => void;
  const copying = new Promise<string>(resolve => {
    mockOnCopy = (uri, destination) => {
      if (uri !== original) return;
      mockOnCopy = undefined;
      mockCopyWait = new Promise(done => { release = done; });
      mockFiles.set(destination, 10);
      resolve(destination);
    };
  });
  let finishLog!: () => void;
  const logPending = new Promise<void>(resolve => { finishLog = resolve; });
  const attaching = videoUploadManager.attach({ ...id, studentId }, {
    ...source, speed: { original: { ...speedOriginal.original, uri: original } },
  }, async () => { await logPending; throw new Error('Set log unavailable'); }, () => request);
  const partial = await copying;
  // Freeze both disks at the interruption. Discard all subsequent writes by the old process.
  const snapshot = await AsyncStorage.getItem('training.videoUploads.v1');
  const originals = await AsyncStorage.getItem('training.videoOriginals.v1');
  const files = new Map(mockFiles);
  finishLog();
  release();
  await attaching;
  await flushSpeedOriginals();
  resetVideoUploadStoreForTests();
  await AsyncStorage.setItem('training.videoUploads.v1', snapshot!);
  await AsyncStorage.setItem('training.videoOriginals.v1', originals!);
  mockFiles.clear();
  files.forEach((size, uri) => mockFiles.set(uri, size));
  if (!available) mockFiles.delete(original);
  mockUploadAsync.mockClear();
  useSessionStore.setState({ user: { id: studentId, phone: '', role: 'coached_student', created_at: '2026-11-05T12:00:00Z' } });
  jest.spyOn(setsRepository, 'upsert').mockResolvedValue({ id: 'restored', logged_at: '2026-12-29T12:00:00Z' });

  const delivered = new Promise<void>(resolve => {
    const unsubscribe = useVideoUploadStore.subscribe(state => {
      if (state.records[key]?.status === 'uploaded') { unsubscribe(); resolve(); }
    });
  });
  const stop = videoUploadManager.start(studentId);
  try {
    await delivered;
    await flushVideoUploads();
    await flushSpeedOriginals();
    const record = useVideoUploadStore.getState().records[key];
    expect(mockUploadAsync).toHaveBeenCalledTimes(1);
    expect(mockFiles.has(partial)).toBe(false);
    if (available) expect(record.pendingOriginal).toBeUndefined();
    if (!available) {
      expect(mockFiles.get(record.localUri!)).toBe(350000);
      return;
    }
    expect(speedEntry('squat', false, { createdAt: record.createdAt, originalUri: record.speedOriginal?.uri })).toBe('measure');
    expect(record.speedOriginal).toMatchObject({ startSeconds: 1, endSeconds: 3 });
    expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
    const saved = JSON.parse((await AsyncStorage.getItem('training.videoUploads.v1'))!);
    expect(saved.records[key].status).toBe('uploaded');
    const side = JSON.parse((await AsyncStorage.getItem('training.videoOriginals.v1'))!);
    expect(side.records[key].speedOriginal).toEqual(record.speedOriginal);
  } finally { stop(); accountSetSync(studentId).stop(); }
});

test('145 the upload is durable before its optional speed original is copied', async () => {
  flags.VBT_ENABLED = true;
  const copy = holdOriginalCopy();
  const attaching = videoUploadManager.attach(id, { ...source, speed: speedOriginal }, async () => 'set-log');
  await copy.waiting;
  await attaching;
  try {
    // What a cold start would read if the process died here.
    const persisted = JSON.parse((await AsyncStorage.getItem('training.videoUploads.v1')) ?? '{"records":{}}');
    expect(persisted.records['student:set'].status).toBe('uploaded');
    const uri = persisted.records['student:set'].localUri;
    expect(mockFiles.get(uri)).toBe(350000);
  } finally { copy.release(); await flushSpeedOriginals(); }
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record).toMatchObject({ status: 'uploaded', speedOriginal: { startSeconds: 1, endSeconds: 3 } });
  expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
  expect(record.localUri).toBeNull();
  expect([...mockFiles.keys()].filter(key => key.startsWith('file:///documents/') && key.endsWith('.mp4'))).toEqual([record.speedOriginal!.uri]);
});

test('145 an interrupted upload cannot resume under its replacement while the speed original is copied', async () => {
  mockUploadAsync.mockRejectedValueOnce(new TypeError('offline'));
  await videoUploadManager.attach(id, source, async () => 'set-log');
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('waiting');
  mockFiles.set('file:///cache/new.mp4', 420000);
  flags.VBT_ENABLED = true;
  const copy = holdOriginalCopy();
  const replacing = videoUploadManager.attach(id, { ...source, uri: 'file:///cache/new.mp4', speed: speedOriginal }, async () => 'set-log');
  await copy.waiting;
  await replacing;
  try {
    const record = useVideoUploadStore.getState().records['student:set'];
    expect(record.status).toBe('uploaded');
    expect(mockFiles.get(record.localUri!)).toBe(420000);
  } finally { copy.release(); await replacing; }
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
});

test('145 an old speed result survives when its replacement cannot be persisted', async () => {
  flags.VBT_ENABLED = true;
  const previous = { ...id, attachmentId: 'old' };
  saveSpeed(previous, measurement);
  mockUploadAsync.mockClear();
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  // Even the upload-only fallback fails when the disk is full.
  storage.mockRejectedValue(new Error('disk full'));
  try {
    await expect(videoUploadManager.attach(id, { ...source, speed: { ...speedOriginal, measurement: { ...measurement, measuredAt: 2 } } },
      async () => 'set-log')).rejects.toThrow('disk full');
  } finally { storage.mockImplementation(write); }
  expect(await readSpeed(previous)).toMatchObject(measurement);
  expect(mockUploadAsync).not.toHaveBeenCalled();
});

test('145 VBT off: signing out during a formal copy still calls ensure once', async () => {
  const stop = videoUploadManager.start('student');
  await settled();
  const ensure = jest.fn(async () => 'set-log');
  let release!: () => void;
  mockCopyWait = new Promise(resolve => { release = resolve; });
  const attaching = videoUploadManager.attach(id, source, ensure);
  await settled();
  const copying = mockOperations.includes('copy:' + source.uri);
  stop();
  release();
  await attaching;
  expect(copying).toBe(true);
  expect(ensure).toHaveBeenCalledTimes(1);
});

test('145 VBT off: a failed cross-day sweep rejects attach and leaves the new video pending', async () => {
  const uri = 'file:///documents/training-videos/old.mp4';
  mockFiles.set(uri, 350000);
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:old': { ...EMPTY_VIDEO_UPLOAD,
    status: 'uploaded', prepared: true, createdAt: Date.now() - 86400000, localUri: uri, sizeBytes: 350000,
    attachmentId: 'old-video', setLogId: 'old-log' } } });
  const write = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => {
    if (key === 'training.videoUploads.v1' && JSON.parse(value).records['student:old']?.localUri === null) {
      jest.mocked(AsyncStorage.setItem).mockImplementation(write);
      throw new Error('sweep failed');
    }
    return write(key, value);
  });
  try {
    await expect(videoUploadManager.attach(id, source, async () => 'set-log')).rejects.toThrow('sweep failed');
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('pending');
  } finally { jest.mocked(AsyncStorage.setItem).mockImplementation(write); }
});

const measurement = { result: { engineVersion: '1', metricVersion: '1', frames: [], reps: [], reason: null },
    circle: { time: 1, x: .2, y: .5, radius: .1 }, startSeconds: 1, endSeconds: 3, diameterM: .45,
    lift: 'squat' as const, exerciseId: 'squat', ordinal: 1, weightKg: 100, reps: 5, measuredAt: 1 };

async function onlineManager() {
  const net = jest.requireMock<typeof import('@react-native-community/netinfo')>('@react-native-community/netinfo');
  let stop!: () => void;
  await new Promise<void>(ready => { stop = videoUploadManager.start('student', ready); });
  const change = jest.mocked(net.addEventListener).mock.calls.at(-1)![0];
  change({ type: 'wifi', isConnected: true, isInternetReachable: true } as never);
  return { stop, switchNetwork: () => change({ type: 'cellular', isConnected: true, isInternetReachable: true } as never) };
}

test('145 switching networks during original copy cannot retire its restart source', async () => {
  flags.VBT_ENABLED = true;
  const { stop, switchNetwork } = await onlineManager();
  const copy = holdOriginalCopy();
  const copying = new Promise<void>(resolve => {
    mockOnCopy = uri => { if (uri === filmed) resolve(); };
  });
  const upload = videoUploadManager.attach(id, { ...source, speed: speedOriginal }, async () => 'set-log');
  try {
    await copying;
    switchNetwork();
    await settled();
    await flushVideoUploads();
    const saved = JSON.parse((await AsyncStorage.getItem('training.videoUploads.v1'))!);
    expect(saved.records['student:set'].status).toBe('uploaded');
    const side = JSON.parse((await AsyncStorage.getItem('training.videoOriginals.v1'))!);
    expect(side.records['student:set']).toMatchObject({ pendingOriginal: speedOriginal.original });
  } finally { copy.release(); await upload; stop(); }
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
});

test('145 switching networks while reading the result never reopens a completed delivery', async () => {
  flags.VBT_ENABLED = true;
  mockFiles.set(filmed, 900000);
  jest.mocked(uploadsRepository.complete).mockClear();
  const { stop, switchNetwork } = await onlineManager();
  let receipt: string | undefined;
  const reading = new Promise<void>(resolve => {
    mockOnResultRead = async () => {
      receipt = JSON.parse((await AsyncStorage.getItem('training.videoUploads.v1'))!).records['student:set'].status;
      switchNetwork();
      resolve();
    };
  });
  const states: string[] = [];
  let unsubscribe!: () => void;
  const delivered = new Promise<void>(resolve => {
    unsubscribe = useVideoUploadStore.subscribe(state => {
      const status = state.records['student:set']?.status;
      if (status) states.push(status);
      if (status === 'uploaded') resolve();
    });
  });
  try {
    await videoUploadManager.attach(id, { ...source, speed: { ...speedOriginal, measurement } }, async () => 'set-log');
    await Promise.all([reading, delivered]);
    await flushVideoUploads();
    expect({ receipt, waiting: states.includes('waiting'), completes: jest.mocked(uploadsRepository.complete).mock.calls.length })
      .toEqual({ receipt: 'uploaded', waiting: false, completes: 1 });
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  } finally { unsubscribe(); stop(); }
});

test('145 cancellation during the result read leaves a pending measurement unbound', async () => {
  const target = { ...id, localVideoId: 'original.mp4' };
  saveSpeed(target, measurement);
  const controller = new AbortController();
  mockOnResultRead = async () => { controller.abort(); };
  await bindSpeedAttachment(target, 'attachment', controller.signal);
  expect(controller.signal.aborted).toBe(true);
  expect(await readSpeed({ ...id, attachmentId: 'attachment' })).toBeNull();
  expect(await readSpeed(target)).toMatchObject(measurement);
});

test.each(['attachmentId', 'localVideoId', 'measurement'])('145 delayed binding stops when %s changes during the read', async field => {
  flags.VBT_ENABLED = true;
  mockFiles.set(filmed, 900000);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const reading = new Promise<void>(resolve => {
    mockOnResultRead = () => { resolve(); return pending; };
  });
  const upload = videoUploadManager.attach(id, { ...source, speed: { ...speedOriginal, measurement } }, async () => 'set-log');
  await reading;
  await upload;
  const previous = useVideoUploadStore.getState().records['student:set'];
  const target = { ...id, attachmentId: 'attachment' };
  if (field === 'measurement') {
    saveSpeed({ ...target, localVideoId: previous.localVideoId }, { ...measurement, measuredAt: 2 });
  } else {
    useVideoUploadStore.setState({ records: { 'student:set': { ...previous, [field]: 'replacement' } } });
  }
  release();
  await settled();
  if (field === 'measurement') expect(await readSpeed(target)).toMatchObject({ measuredAt: 2 });
  else {
    expect(await readSpeed(target)).toBeNull();
    expect(await readSpeed({ ...id, localVideoId: previous.localVideoId })).toMatchObject(measurement);
  }
});

test.each([0, 1, 2])('145 measured delivery keeps the original and retries or allows remeasurement after %i result write failures', async failures => {
  flags.VBT_ENABLED = true;
  mockResultFailures = failures;
  mockFiles.set(filmed, 900000);
  const feedback = jest.spyOn(coachFeedback, 'android').mockImplementation(() => {});
  await videoUploadManager.attach(id, { ...source, speed: { ...speedOriginal, measurement } }, async () => 'set-log');
  await flushVideoUploads();
  await flushSpeedOriginals();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await flushSpeedOriginals();
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record).toMatchObject({ status: 'uploaded', speedOriginal: { startSeconds: 1, endSeconds: 3 } });
  expect(mockFiles.get(record.speedOriginal!.uri)).toBe(900000);
  expect(mockResultFailures).toBe(0);
  const result = await readSpeed({ ...id, attachmentId: 'attachment' });
  if (failures === 2) {
    expect(feedback).toHaveBeenCalled();
    expect(result).toBeNull();
    expect(speedEntry('squat', !!result, { createdAt: record.createdAt, originalUri: record.speedOriginal?.uri })).toBe('measure');
  } else {
    expect(result).toMatchObject(measurement);
  }
  expect(await readSpeed({ ...id, attachmentId: 'another' })).toBeNull();
});

const MiB = 1024 * 1024;
function replayEntry(key: string) {
  const row = useVideoUploadStore.getState().records['student:' + key];
  const uri = row.speedOriginal?.uri;
  return speedEntry('squat', false, { createdAt: row.createdAt, originalUri: uri && mockFiles.has(uri) ? uri : undefined });
}

test('145 a rejected original sweep retries without evicting another video or blocking delivery', async () => {
  flags.VBT_ENABLED = true;
  const old = 'file:///documents/training-videos/old.mp4';
  mockFiles.set(old, 50 * MiB);
  mockFiles.set(filmed, 460 * MiB);
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:old': { ...EMPTY_VIDEO_UPLOAD,
    status: 'uploaded', prepared: true, createdAt: Date.now(), localUri: old, sizeBytes: 50 * MiB,
    attachmentId: 'old-video', setLogId: 'old-log' } } });
  jest.mocked(uploadsRepository.complete).mockClear();
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  let swept = 0;
  storage.mockImplementation(async (key, value) => {
    const rows = key.startsWith('training.video') && JSON.parse(value).records;
    if ((rows?.['student:old']?.localUri === null || rows?.['student:set']?.originalCleared) && ++swept === 1)
      throw new Error('sweep failed');
    return write(key, value);
  });
  try {
    await videoUploadManager.attach(id, { ...source, speed: speedOriginal }, async () => 'set-log');
    await flushSpeedOriginals();
    expect(uploadsRepository.complete).toHaveBeenCalledTimes(1);
    expect(mockFiles.get(old)).toBe(50 * MiB);
    expect(swept).toBe(2);
    resetVideoUploadStoreForTests();
    await useVideoUploadStore.getState().hydrate();
    await flushSpeedOriginals();
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
    expect(replayEntry('set')).toBeNull();
  } finally { storage.mockImplementation(write); }
});

test.each([false, true])('145 zero range survives a rejected duration read and reload (transcode %s)', async transcode => {
  flags.VBT_ENABLED = true;
  mockNeedsTranscode = transcode;
  mockTrimInfo.mockRejectedValueOnce(new Error('metadata not ready'));
  jest.mocked(uploadsRepository.complete).mockClear();
  const speed = { original: { uri: source.uri, startSeconds: 0, endSeconds: 0 } };
  await videoUploadManager.attach(id, { ...source, speed }, async () => 'set-log');
  await flushSpeedOriginals();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await flushSpeedOriginals();
  expect(uploadsRepository.complete).toHaveBeenCalledTimes(1);
  expect(replayEntry('set')).toBe('measure');
  expect(useVideoUploadStore.getState().records['student:set'].speedOriginal).toMatchObject({ startSeconds: 0, endSeconds: 4 });
  expect(mockTrimInfo).toHaveBeenCalledTimes(2);
});

test.each([
  { size: 250, measured: false, expected: ['measure', 'measure'] },
  { size: 260, measured: false, expected: [null, 'measure'] },
  { size: 260, measured: true, expected: ['measure', null] },
])('145 two $size MiB originals respect the limit and measured-first order (second measured $measured)', async ({ size, measured, expected }) => {
  flags.VBT_ENABLED = true;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 29, 12).getTime());
  for (const stableSetId of ['first', 'second']) {
    mockFiles.set(source.uri, 350000);
    mockFiles.set(filmed, size * MiB);
    const speed = measured && stableSetId === 'second' ? { ...speedOriginal, measurement } : speedOriginal;
    await videoUploadManager.attach({ ...id, stableSetId }, { ...source, speed }, async () => stableSetId);
    await flushSpeedOriginals();
    if (stableSetId === 'first') expect(replayEntry('first')).toBe('measure');
    clock.mockReturnValue(Date.now() + 1000);
  }
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await flushSpeedOriginals();
  expect(['first', 'second'].map(replayEntry)).toEqual(expected);
  if (measured) expect(await readSpeed({ ...id, stableSetId: 'second', attachmentId: 'attachment' })).toMatchObject(measurement);
});

test('145 a slow transfer does not charge a temporary trim against two 250 MiB originals', async () => {
  flags.VBT_ENABLED = true;
  for (const stableSetId of ['first', 'second']) {
    mockFiles.set(source.uri, 350000);
    mockFiles.set(filmed, 250 * MiB);
    await videoUploadManager.attach({ ...id, stableSetId }, { ...source, speed: speedOriginal }, async () => {
      await flushSpeedOriginals();
      return stableSetId;
    });
    await flushSpeedOriginals();
  }
  expect(['first', 'second'].map(replayEntry)).toEqual(['measure', 'measure']);
});

test('145 blocked metadata reads and invalid retries keep a recoverable source through transcoding', async () => {
  flags.VBT_ENABLED = true;
  mockNeedsTranscode = true;
  const invalid = { displayWidth: 720, displayHeight: 1280, durationMs: 0 };
  let release!: () => void;
  const blocked = new Promise<typeof invalid>(resolve => { release = () => resolve(invalid); });
  mockTrimInfo.mockImplementationOnce(() => blocked).mockResolvedValueOnce({ ...invalid, durationMs: NaN });
  jest.mocked(uploadsRepository.complete).mockClear();
  const speed = { original: { uri: source.uri, startSeconds: 0, endSeconds: 0 } };
  try {
    await videoUploadManager.attach(id, { ...source, speed }, async () => 'set-log');
    expect(uploadsRepository.complete).toHaveBeenCalledTimes(1);
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  } finally { release(); await flushSpeedOriginals(); }
  expect(mockTrimInfo).toHaveBeenCalledTimes(2);
  expect(replayEntry('set')).toBeNull();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  await flushSpeedOriginals();
  const row = useVideoUploadStore.getState().records['student:set'];
  expect(mockFiles.get(row.pendingOriginal!.uri)).toBe(350000);
  expect(mockFiles.get(row.localUri!)).toBe(200000);
  const { stop } = await onlineManager();
  try {
    await flushSpeedOriginals();
    expect(replayEntry('set')).toBe('measure');
    expect(uploadsRepository.complete).toHaveBeenCalledTimes(1);
  } finally { stop(); }
});

test.each(['pending', 'registered', 'cleared'])('145 a stalled %s original snapshot cannot hold either formal delivery', async stage => {
  flags.VBT_ENABLED = true;
  mockFiles.set(filmed, 501 * MiB);
  jest.mocked(uploadsRepository.complete).mockClear();
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  let release!: () => void;
  let started!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  storage.mockImplementation(async (key, value) => {
    if (key === 'training.videoOriginals.v1') {
      const row = JSON.parse(value).records['student:set'];
      if (stage === 'pending' ? row.pendingOriginal : stage === 'registered' ? row.speedOriginal : row.originalCleared) {
        started();
        await blocked;
        throw new Error('original storage unavailable');
      }
    }
    return write(key, value);
  });
  try {
    const upload = videoUploadManager.attach(id, { ...source, speed: speedOriginal }, async () => 'set-log');
    await writing;
    await upload;
    expect(uploadsRepository.complete).toHaveBeenCalledTimes(1);
    mockFiles.set(source.uri, 350000);
    await videoUploadManager.attach({ ...id, stableSetId: 'other' }, source, async () => 'other');
    expect(uploadsRepository.complete).toHaveBeenCalledTimes(2);
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  } finally {
    release();
    await flushSpeedOriginals();
    storage.mockImplementation(write);
  }
});

test('145 removing the measured set during a capacity read preserves the other original', async () => {
  flags.VBT_ENABLED = true;
  const now = Date.now();
  const first = 'file:///documents/training-videos/first.mp4';
  const second = 'file:///documents/training-videos/second.mp4';
  const rows: Record<string, VideoUploadRecord> = {};
  for (const uri of [first, second]) {
    const name = uri === first ? 'first' : 'second';
    mockFiles.set(uri, 260 * MiB);
    rows['student:' + name] = { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', prepared: true, createdAt: now,
      localVideoId: name, attachmentId: name, speedOriginal: { uri, startSeconds: 1, endSeconds: 3 } };
  }
  useVideoUploadStore.setState({ hydrated: true, records: rows });
  const other = { studentId: 'student', stableSetId: 'second' };
  saveSpeed({ ...other, attachmentId: 'second', localVideoId: 'second' }, measurement);
  mockOnResultRead = () => videoUploadManager.remove(other);
  const { stop } = await onlineManager();
  try {
    await flushSpeedOriginals();
    expect(mockFiles.has(second)).toBe(false);
    expect(replayEntry('first')).toBe('measure');
  } finally { stop(); }
});

test('145 yesterday’s original alone cannot cause a rejecting ordinary sweep during attach', async () => {
  flags.VBT_ENABLED = true;
  const original = 'file:///documents/training-videos/old.mp4';
  mockFiles.set(original, 900000);
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:old': { ...EMPTY_VIDEO_UPLOAD,
    status: 'uploaded', prepared: true, createdAt: Date.now() - 86400000, localVideoId: 'old',
    speedOriginal: { uri: original, startSeconds: 1, endSeconds: 3 }, attachmentId: 'old' } } });
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  storage.mockImplementation(async (key, value) => {
    if (key === 'training.videoUploads.v1' && !JSON.parse(value).records['student:old'].prepared)
      throw new Error('unexpected ordinary sweep');
    return write(key, value);
  });
  try {
    await videoUploadManager.attach(id, source, async () => 'set-log');
    await flushSpeedOriginals();
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
    expect(mockFiles.has(original)).toBe(false);
  } finally { storage.mockImplementation(write); }
});

test.each(['stalled', 'rejected'])('145 cold start with a %s original read still delivers and protects old originals', async fault => {
  const previous = await attachWithSnapshotFault(() => false);
  const uri = previous.speedOriginal!.uri;
  resetVideoUploadStoreForTests();
  const storage = jest.mocked(AsyncStorage.getItem);
  const read = storage.getMockImplementation()!;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  storage.mockImplementation(async key => {
    if (key === 'training.videoOriginals.v1') {
      if (fault === 'rejected') throw new Error('unreadable');
      await blocked;
    }
    return read(key);
  });
  mockFiles.set(source.uri, 350000);
  const upload = videoUploadManager.attach({ ...id, stableSetId: 'next' }, source, async () => 'next-log');
  let stop: (() => void) | undefined;
  try {
    await settled();
    expect(mockOperations.filter(op => op === 'copy:' + source.uri)).toHaveLength(2);
    await upload;
    expect(useVideoUploadStore.getState().records['student:next'].status).toBe('uploaded');
    stop = (await onlineManager()).stop;
  } finally {
    release();
    await upload;
    await flushSpeedOriginals();
    storage.mockImplementation(read);
    stop?.();
  }
  expect(mockFiles.get(uri)).toBe(900000);
});

test('145 a shared direct original stays out of ordinary cleanup until the cold index arrives', async () => {
  flags.VBT_ENABLED = true;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(new Date(2026, 11, 28, 12).getTime());
  await videoUploadManager.attach(id, { ...source, speed: { original: { ...speedOriginal.original, uri: source.uri } } },
    async () => 'set-log');
  await flushSpeedOriginals();
  const original = useVideoUploadStore.getState().records['student:set'].speedOriginal!;
  resetVideoUploadStoreForTests();
  clock.mockReturnValue(Date.now() + 86400000);
  const storage = jest.mocked(AsyncStorage);
  const read = storage.getItem.getMockImplementation()!;
  const write = storage.setItem.getMockImplementation()!;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  storage.getItem.mockImplementation(async key => {
    if (key === 'training.videoOriginals.v1') await blocked;
    return read(key);
  });
  storage.setItem.mockImplementation(async (key, value) => {
    if (key === 'training.videoUploads.v1' && !JSON.parse(value).records['student:set'].prepared)
      throw new Error('shared file leaked into ordinary sweep');
    return write(key, value);
  });
  mockFiles.set(source.uri, 350000);
  try {
    await videoUploadManager.attach({ ...id, stableSetId: 'next' }, source, async () => 'new-log');
    expect(useVideoUploadStore.getState().records['student:next'].status).toBe('uploaded');
    expect(mockFiles.get(original.uri)).toBe(350000);
  } finally {
    release();
    await flushSpeedOriginals();
    storage.getItem.mockImplementation(read);
    storage.setItem.mockImplementation(write);
  }
  expect(mockFiles.has(original.uri)).toBe(false);
});
