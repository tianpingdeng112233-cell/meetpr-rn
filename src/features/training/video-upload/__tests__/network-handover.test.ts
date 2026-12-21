import * as buildTrack from '@/config/build-track';
import { registerStudentTelemetry } from '@/analytics/student-action';
// Diagnostic boundary simulation, NOT a recording of the Xiaomi native transport.
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { videosRepository } from '@/api/domains/videos';
import { redirectSystemPath } from '@/app/+native-intent';
import { PartUploadError } from "../multipart";
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as analytics from '@/analytics/client';
import { uploadsRepository } from '@/api/domains/uploads';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { classifyUploadFailure, videoUploadManager } from '../manager';
import { EMPTY_VIDEO_UPLOAD } from '../model';
import { flushVideoUploads, hydrateRemoteVideoAttachments, resetVideoUploadStoreForTests, useVideoUploadStore } from '../store';

let mockNetwork: (state: { type: string; isConnected: boolean; isInternetReachable: boolean }) => void;
let mockPartUrl: string;
const mockReadBytes = jest.fn<() => Uint8Array>();
let mockCancelHangs = false;
let mockUploadHangs = true;
let releaseUpload: () => void;
let releaseCancel: () => void;
const mockUpload = jest.fn<() => Promise<{ status: number; headers: { ETag: string }; body: string }>>();
const mockCancel = jest.fn<() => Promise<void>>();
const mockRemove = jest.fn<(id: string) => Promise<void>>();
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../training-video-module', () => ({ stripUploadLocation: async () => false }));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: (listener: typeof mockNetwork) => { mockNetwork = listener; return () => {}; } }));
jest.mock('@/analytics', () => ({ AnalyticsEvent: { MediaUpload: 'media_upload' }, track: async () => {} }));
jest.mock('../failure-notifier', () => ({ notifyUploadFailures: () => {} }));
jest.mock('../native', () => ({
  ...jest.requireActual<typeof import('../native-error')>('../native-error'),
  retainVideoSource: async (source: unknown) => source,
  prepareTrainingVideo: async () => ({ localUri: 'file:///diagnose.mp4', sizeBytes: 1 }),
  localVideoSize: () => 1, cleanOrphanVideos: () => {}, deleteLocalVideo: () => {}, cancelVideoCompression: () => {},
}));
jest.mock('@/api/domains/uploads', () => ({ uploadsRepository: {
  initiate: async () => ({ attachment_id: 'attachment', upload_id: 'upload', part_urls: [{ part_number: 1, url: mockPartUrl }] }),
  complete: async (id: string) => ({ id }), abort: async () => {}, remove: (id: string) => mockRemove(id),
} }));
jest.mock('expo-file-system/legacy', () => ({ FileSystemUploadType: { BINARY_CONTENT: 0 }, createUploadTask: () => ({ uploadAsync: mockUpload, cancelAsync: mockCancel }) }));
jest.mock('expo-file-system', () => ({
  File: class {
    uri = 'file:///diagnose.mp4'; size = 1; exists = true;
    open() { return { offset: 0, readBytes: mockReadBytes, close() {} }; }
    write() {} delete() {}
  },
  Directory: class { exists = false; create() {} delete() {} }, Paths: { cache: 'file:///cache' },
}));
let dispose: (() => void) | undefined;
let attaching: Promise<void> | undefined;
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
beforeEach(async () => {
  mockPartUrl = 'https://example.invalid/part';
  mockReadBytes.mockReset().mockReturnValue(new Uint8Array(1));
  mockRemove.mockReset().mockResolvedValue();
  jest.useFakeTimers({ now: new Date('2026-10-02T12:00:00Z') });
  await AsyncStorage.clear(); resetVideoUploadStoreForTests();
  mockUpload.mockReset().mockImplementation(() => mockUploadHangs
    ? new Promise(resolve => { releaseUpload = () => resolve({ status: 200, headers: { ETag: 'etag' }, body: '' }); })
    : Promise.resolve({ status: 200, headers: { ETag: 'etag' }, body: '' }));
  mockCancel.mockReset().mockImplementation(() => mockCancelHangs
    ? new Promise(resolve => { releaseCancel = resolve; }) : Promise.resolve());
});
afterEach(async () => {
  dispose?.(); releaseCancel?.(); releaseUpload?.(); await attaching; await flushVideoUploads();
  jest.restoreAllMocks();
  jest.useRealTimers();
});
test.each([
  ['native upload succeeds', false, false, true],
  ['native timeout cancellation settles', true, false, true],
  ['native upload AND cancellation stay pending after handover', true, true, true],
  ['minimal: same pending native calls without handover', true, true, false],
])('%s: stalled transfers keep retrying beyond the old deadline', async (_label, uploadHangs, cancelHangs, handover) => {
  mockUploadHangs = uploadHangs; mockCancelHangs = cancelHangs;
  dispose = videoUploadManager.start('student'); await flush();
  mockNetwork({ type: 'wifi', isConnected: true, isInternetReachable: true });
  attaching = videoUploadManager.attach({ studentId: 'student', stableSetId: 'set' }, {
    uri: 'file:///diagnose.mp4', width: 720, height: 1280, durationMs: 1000,
    mimeType: 'video/mp4', fileName: null, codec: null, rotationDegrees: 0,
  }, async () => 'set-log');
  await flush(); expect(mockUpload).toHaveBeenCalledTimes(1);
  if (handover) {
    mockNetwork({ type: 'none', isConnected: false, isInternetReachable: false });
    mockNetwork({ type: 'cellular', isConnected: true, isInternetReachable: true });
  }
  await jest.advanceTimersByTimeAsync(31 * 60_000);
  const record = useVideoUploadStore.getState().records['student:set'];
  expect(record.status).toBe(uploadHangs ? 'waiting' : 'uploaded');
});

test.each([true, false])('a stalled upload retries once when connectivity changes (offline gap: %s)', async (offline) => {
  mockUploadHangs = true; mockCancelHangs = true;
  dispose = videoUploadManager.start('student'); await flush();
  mockNetwork({ type: 'wifi', isConnected: true, isInternetReachable: true });
  attaching = videoUploadManager.attach({ studentId: 'student', stableSetId: 'set' }, {
    uri: 'file:///diagnose.mp4', width: 720, height: 1280, durationMs: 1000,
    mimeType: 'video/mp4', fileName: null, codec: null, rotationDegrees: 0,
  }, async () => 'set-log');
  await flush();
  mockUploadHangs = false;
  if (offline) mockNetwork({ type: 'none', isConnected: false, isInternetReachable: false });
  mockNetwork({ type: 'cellular', isConnected: true, isInternetReachable: true });
  mockNetwork({ type: 'cellular', isConnected: true, isInternetReachable: true });
  await flush();
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  expect(mockUpload).toHaveBeenCalledTimes(2);
});

test('removing a video during network handover does not start a replacement upload', async () => {
  mockUploadHangs = true; mockCancelHangs = true;
  dispose = videoUploadManager.start('student'); await flush();
  mockNetwork({ type: 'wifi', isConnected: true, isInternetReachable: true });
  const id = { studentId: 'student', stableSetId: 'set' };
  attaching = videoUploadManager.attach(id, {
    uri: 'file:///diagnose.mp4', width: 720, height: 1280, durationMs: 1000,
    mimeType: 'video/mp4', fileName: null, codec: null, rotationDegrees: 0,
  }, async () => 'set-log');
  await flush();
  mockNetwork({ type: 'cellular', isConnected: true, isInternetReachable: true });
  let finishRemoval!: () => void;
  mockRemove.mockImplementationOnce(() => new Promise(resolve => { finishRemoval = resolve; }));
  const removing = videoUploadManager.remove(id);
  await flush();
  try {
    expect(mockUpload).toHaveBeenCalledTimes(1);
  } finally {
    finishRemoval();
    await removing;
  }
  expect(useVideoUploadStore.getState().records['student:set']).toBeUndefined();
  expect(mockRemove).toHaveBeenCalledWith('attachment');
});

test.each([
  [408, 'network'], [429, 'network'], [503, 'network'],
  [400, 'session'], [403, 'session'], [404, 'session'], [401, 'deterministic'],
])('classifies OSS %s as %s', (status, kind) => {
  expect(classifyUploadFailure(new PartUploadError(Number(status)))).toBe(kind);
});

function attachOnePart() {
  return videoUploadManager.attach({ studentId: 'student', stableSetId: 'set' }, {
    uri: 'file:///diagnose.mp4', width: 720, height: 1280, durationMs: 1000,
    mimeType: 'video/mp4', fileName: null, codec: null, rotationDegrees: 0,
  }, async () => 'set-log');
}

async function startWithPart400(failures: number) {
  let sequence = 0;
  const initiate = jest.spyOn(uploadsRepository, 'initiate').mockImplementation(async () => ({
    attachment_id: `attachment-${++sequence}`, upload_id: `upload-${sequence}`,
    part_urls: [{ part_number: 1, url: mockPartUrl }],
  }));
  const abort = jest.spyOn(uploadsRepository, 'abort');
  for (let i = 0; i < failures; i++)
    mockUpload.mockResolvedValueOnce({ status: 400, headers: { ETag: '' }, body: '' });
  mockUpload.mockResolvedValue({ status: 200, headers: { ETag: 'ok' }, body: '' });
  dispose = videoUploadManager.start('student');
  await flush();
  return { initiate, abort };
}

test('one part 400 retires the old session and delivers automatically without a failed state', async () => {
  const { initiate, abort } = await startWithPart400(1);
  const statuses: string[] = [];
  const unsubscribe = useVideoUploadStore.subscribe(({ records }) => {
    if (records['student:set']) statuses.push(records['student:set'].status);
  });
  registerStudentTelemetry({ scope: () => 'accepted', emit: () => {} });
  const track = jest.spyOn(analytics, 'track');
  try {
    await attachOnePart();
    expect(statuses).not.toContain('failed');
    expect(abort.mock.calls).toEqual([['attachment-1']]);
    expect(initiate).toHaveBeenCalledTimes(2);
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
      status: 'uploaded', attachmentId: 'attachment-2', setLogId: 'set-log',
    });
    expect(track.mock.calls.filter(([name]) => name === 'client_error').map(([, props]) => props?.code))
      .toEqual(['video.upload.part_http400', 'video.upload.session_restart']);
  } finally {
    unsubscribe();
    registerStudentTelemetry({ scope: () => undefined, emit: () => {} });
  }
});

test('four consecutive part 400s exhaust three restarts and persist the last abort until it succeeds', async () => {
  const { initiate, abort } = await startWithPart400(4);
  abort.mockResolvedValueOnce().mockResolvedValueOnce().mockResolvedValueOnce()
    .mockRejectedValueOnce(new TypeError('offline'));
  await attachOnePart();
  expect(initiate).toHaveBeenCalledTimes(4);
  expect(abort.mock.calls.flat()).toEqual(['attachment-1', 'attachment-2', 'attachment-3', 'attachment-4']);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'failed', restarts: 3, session: null, localUri: 'file:///diagnose.mp4',
  });
  dispose?.();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(Object.keys(useVideoUploadStore.getState().abandoned)).toEqual(['attachment-4']);
  dispose = videoUploadManager.start('student');
  await jest.advanceTimersByTimeAsync(0);
  expect(abort).toHaveBeenNthCalledWith(5, 'attachment-4');
  expect(useVideoUploadStore.getState().abandoned).toEqual({});
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('failed');
  expect(initiate).toHaveBeenCalledTimes(4);
});

test('manual retry after part 400 exhaustion delivers the retained video in a new session', async () => {
  const { initiate } = await startWithPart400(4);
  await attachOnePart();
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('failed');
  await videoUploadManager.retry({ studentId: 'student', stableSetId: 'set' });
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'uploaded', attachmentId: 'attachment-5', setLogId: 'set-log', localUri: 'file:///diagnose.mp4',
  });
  expect(initiate).toHaveBeenCalledTimes(5);
});

test('cold start between a part 400 and its replacement resumes the interrupted upload', async () => {
  const { initiate, abort } = await startWithPart400(1);
  abort.mockImplementationOnce(async () => { dispose?.(); });
  await attachOnePart();
  expect(initiate).toHaveBeenCalledTimes(1);
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({ restarts: 1, session: null });
  dispose = videoUploadManager.start('student');
  await jest.advanceTimersByTimeAsync(0);
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'uploaded', attachmentId: 'attachment-2', setLogId: 'set-log',
  });
  expect(initiate).toHaveBeenCalledTimes(2);
});

test('a pre-upgrade failed part 400 waits for manual retry even with a saved diagnostic code', async () => {
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 2, records: {
    'student:set': {
      ...EMPTY_VIDEO_UPLOAD, status: 'failed', prepared: true, localUri: 'file:///diagnose.mp4', sizeBytes: 1,
      setLogId: 'set-log', attachmentId: 'old', reportedCodes: ['video.upload.part_http400'],
      session: { attachment_id: 'old', upload_id: 'upload', part_urls: [{ part_number: 1, url: mockPartUrl }] },
      retry: { failure: 'deterministic', failureCount: 1, firstFailureAt: 0, lastFailureAt: 0 },
    },
  } }));
  mockUpload.mockResolvedValue({ status: 200, headers: { ETag: 'ok' }, body: '' });
  dispose = videoUploadManager.start('student');
  await jest.advanceTimersByTimeAsync(0);
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('failed');
  expect(mockUpload).not.toHaveBeenCalled();
  await videoUploadManager.retry({ studentId: 'student', stableSetId: 'set' });
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    status: 'uploaded', setLogId: 'set-log', attachmentId: 'old',
  });
});

test.each([503, 429, 408, 'timeout'] as const)(
  'persistent part %s respects PUT backoff through 600 seconds',
  async (failure) => {
    const attempts: number[] = [];
    const start = Date.now();
    mockUpload.mockImplementation(async () => {
      attempts.push((Date.now() - start) / 1000);
      if (failure === 'timeout') throw new Error('SocketTimeoutException: timed out');
      return { status: failure, headers: { ETag: '' }, body: '' };
    });
    dispose = videoUploadManager.start('student');
    await flush();
    await attachOnePart();
    await jest.advanceTimersByTimeAsync(600_000);
    expect(attempts).toEqual([0, 60, 180, 480]);
    const record = useVideoUploadStore.getState().records['student:set'];
    expect(record.status).toBe('waiting');
    expect(record.restarts ?? 0).toBe(0);
  },
);

test('a failure notification leaves other videos in their PUT backoff', async () => {
  mockUpload.mockResolvedValue({ status: 503, headers: { ETag: '' }, body: '' });
  dispose = videoUploadManager.start('student');
  await flush();
  await attachOnePart();
  await videoUploadManager.retryAll('student');
  expect(mockUpload).toHaveBeenCalledTimes(1);
});

test('debug logcat identifies the requests and diagnostics across a resumed session after consent', async () => {
  registerStudentTelemetry({scope:()=> 'accepted',emit:()=>{}});
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    mockUpload.mockResolvedValueOnce({ status: 503, headers: { ETag: '' }, body: '' })
      .mockResolvedValue({ status: 200, headers: { ETag: 'etag' }, body: '' });
    dispose = videoUploadManager.start('student');
    await flush();
    await attachOnePart();
    await jest.advanceTimersByTimeAsync(60_000);
    expect(log.mock.calls.map(([line]) => line)).toEqual(expect.arrayContaining([
      '[122] initiate set parts=1 partSize=5242880', '[122] session upload lanes=3 savedParts=[]',
      '[122] PUT set part=1', '[122] set video.upload.part_http503', '[122] complete upload parts=[1]',
    ]));
    expect(log.mock.calls.filter(([line]) => line === '[122] PUT set part=1')).toHaveLength(2);
  } finally { log.mockRestore(); registerStudentTelemetry({scope:()=>undefined,emit:()=>{}}); }
});

test.each(['reconnect', 'change type'])('%s wakes a waiting upload even when the reachability probe stays false', async (event) => {
  mockUpload.mockResolvedValueOnce({ status: 503, headers: { ETag: '' }, body: '' })
    .mockResolvedValue({ status: 200, headers: { ETag: 'etag' }, body: '' });
  dispose = videoUploadManager.start('student');
  await flush();
  mockNetwork({ type: 'wifi', isConnected: true, isInternetReachable: false });
  await attachOnePart();
  if (event === 'reconnect') mockNetwork({ type: 'none', isConnected: false, isInternetReachable: false });
  mockNetwork({ type: 'cellular', isConnected: true, isInternetReachable: false });
  await flush();
  expect(mockUpload).toHaveBeenCalledTimes(2);
});

test('a cold legacy command preserves the v1 snapshot until reload', async () => {
  mockUpload.mockResolvedValue({ status: 503, headers: { ETag: '' }, body: '' });
  await attachOnePart();
  let finishList!: () => void;
  const list = jest.spyOn(videosRepository, 'list').mockImplementationOnce(() =>
    new Promise(resolve => { finishList = () => resolve({ videos: [] }); }));
  const refresh = hydrateRemoteVideoAttachments('student', [{ stableSetId: 'set', setLogId: 'set-log' }]);
  await flush();
  redirectSystemPath({ path: 'meetpr://dev-122?cmd=legacy&networkSet=set', initial: true });
  dispose = videoUploadManager.start('student');
  await jest.advanceTimersByTimeAsync(600_000);
  expect(mockUpload).toHaveBeenCalledTimes(1);
  finishList();
  await refresh;
  list.mockRestore();
  const stored = JSON.parse((await AsyncStorage.getItem('training.videoUploads.v1'))!);
  expect(stored.version).toBe(1);
  expect(stored.records['student:set']).toMatchObject({ status: 'failed', retry: { failure: 'network' } });
});

test('logcat marks injected PUTs separately from native requests', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    dispose = videoUploadManager.start('student');
    await flush();
    redirectSystemPath({ path: 'meetpr://dev-122?cmd=fault&stage=part&status=503&times=1', initial: false });
    await attachOnePart();
    expect(log).toHaveBeenCalledWith('[122] PUT set part=1 injected=503');
    expect(mockUpload).not.toHaveBeenCalled();
  } finally { log.mockRestore(); registerStudentTelemetry({scope:()=>undefined,emit:()=>{}}); }
});

test.each(['stream was reset: CANCEL', '某厂商的本地化网络错误'])(
  'an unrecognized transport rejection keeps waiting after ten failures: %s', async message => {
    mockUpload.mockRejectedValue(new Error(message));
    dispose = videoUploadManager.start('student'); await flush();
    await attachOnePart();
    await jest.advanceTimersByTimeAsync(5_580_000);
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
      status: 'waiting', retry: { failure: 'network', failureCount: 10 },
    });
    expect(mockUpload).toHaveBeenCalledTimes(10);
    mockUpload.mockResolvedValue({ status: 200, headers: { ETag: 'ok' }, body: '' });
    await jest.advanceTimersByTimeAsync(900_000);
    expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
  },
);

test.each([
  ['missing ETag', undefined], ['blank multipart URL', ' '], ['relative multipart URL', '/part/1'],
  ['non-HTTP multipart URL', 'ftp://example.invalid/part'], ['disk full', undefined], ['localized file read failure', undefined],
])(
  '%s leaves the local video available after the sixth consecutive failure', async (failure, partUrl) => {
    mockUpload.mockResolvedValue({ status: 200, headers: { ETag: 'ok' }, body: '' });
    if (partUrl !== undefined) mockPartUrl = partUrl;
    if (failure === 'missing ETag') mockUpload.mockResolvedValue({ status: 200, headers: { ETag: '' }, body: '' });
    if (failure === 'localized file read failure') mockReadBytes.mockImplementation(() => { throw new Error('读取失败'); });
    if (failure === 'disk full') mockReadBytes.mockImplementation(() => { throw new Error('ENOSPC'); });
    dispose = videoUploadManager.start('student'); await flush();
    await attachOnePart();
    await jest.advanceTimersByTimeAsync(1_080_000);
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
      status: 'waiting', retry: { failure: 'unknown', failureCount: 5 },
    });
    await jest.advanceTimersByTimeAsync(900_000);
    expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
      status: 'failed', localUri: 'file:///diagnose.mp4', retry: { failure: 'unknown', failureCount: 6 },
    });
  },
);

test('a missing ETag can be corrected with a manual retry', async () => {
  mockUpload.mockResolvedValue({ status: 200, headers: { ETag: '' }, body: '' });
  dispose = videoUploadManager.start('student'); await flush();
  await attachOnePart();
  await jest.advanceTimersByTimeAsync(2 * 3600_000);
  mockUpload.mockResolvedValue({ status: 200, headers: { ETag: 'ok' }, body: '' });
  await videoUploadManager.retry({ studentId: 'student', stableSetId: 'set' });
  expect(useVideoUploadStore.getState().records['student:set'].status).toBe('uploaded');
});

test.each(['ENOSPC', 'ERR_FILE_READ', 'ERR_FILE_WRITE', 'VIDEO_PROCESSING_TIMEOUT'])(
  '%s identifies a non-network failure even inside a native processing error', code => {
    const { VideoNativeError } = jest.requireActual<typeof import('../native-error')>('../native-error');
    const cause = Object.assign(new Error('操作失败'), { code });
    expect(classifyUploadFailure(cause)).toBe('unknown');
    expect(classifyUploadFailure(new VideoNativeError('Could not prepare video', { cause, deterministic: true }))).toBe('unknown');
  },
);

test('message-only disk exhaustion is a non-network failure', () => {
  expect(classifyUploadFailure(new Error('write failed: No space left on device'))).toBe('unknown');
});

test('schema validation identifies malformed responses even inside the API client wrapper', () => {
  const cause = z.string().safeParse(null).error!;
  expect(classifyUploadFailure(cause)).toBe('unknown');
  expect(classifyUploadFailure(new ApiError('network', '响应格式错误', { status: 200, cause }))).toBe('unknown');
});

test('CN initial UNKNOWN then wifi does not cancel or retry a pending upload', async () => {
  const track = jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  try {
    mockUploadHangs = true;
    mockCancelHangs = false;
    dispose = videoUploadManager.start('student');
    await flush();
    const notifyManager = mockNetwork;
    attaching = attachOnePart();
    await flush();
    expect(mockUpload).toHaveBeenCalledTimes(1);
    notifyManager({ type: 'unknown', isConnected: false, isInternetReachable: false });
    notifyManager({ type: 'wifi', isConnected: true, isInternetReachable: true });
    await flush();
    expect(mockCancel).not.toHaveBeenCalled();
    expect(mockUpload).toHaveBeenCalledTimes(1);
    mockUploadHangs = false;
    notifyManager({ type: 'none', isConnected: false, isInternetReachable: false });
    notifyManager({ type: 'wifi', isConnected: true, isInternetReachable: true });
    await flush();
    expect(mockUpload).toHaveBeenCalledTimes(2);
  } finally { track.restore(); }
});
