import { UploadInitiateRequestSchema } from '@/api/domains/uploads';
import { ApiError } from '@/api/client';
import { test, expect, jest } from '@jest/globals';
import * as buildTrack from '@/config/build-track';
import { withdrawPrivacyNotice } from '@/analytics/client';
import { EMPTY_VIDEO_UPLOAD, videoUploadReducer } from '../model';
import {
  useVideoUploadStore,
  resetVideoUploadStoreForTests,
  flushVideoUploads,
} from '../store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { runPreparedVideoUpload } from '../upload-runner';
import { installUploadDebug } from '../debug';
import { redirectSystemPath } from '@/app/+native-intent';
import { PartUploadError, SwitchToLowVideo, UploadCancelledError, uploadFileParts } from '../multipart';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual(
    '@react-native-async-storage/async-storage/jest/async-storage-mock',
  ),
);
const mib = 1024 * 1024;
const session = {
  attachment_id: 'attachment',
  upload_id: 'upload',
  part_urls: [{ part_number: 1, url: 'https://part/1' }],
};
test('session and each ETag survive store persistence and cold hydration', async () => {
  await AsyncStorage.clear();
  resetVideoUploadStoreForTests();
  const dispatch = useVideoUploadStore.getState().dispatch;
  dispatch('student', 'set', { type: 'uploadSession', session, partBytes: 5 * mib, weak: true });
  dispatch('student', 'set', {
    type: 'partCompleted',
    part: { part_number: 1, etag: '"etag"' },
  });
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(useVideoUploadStore.getState().records['student:set']).toMatchObject({
    session, sessionPartBytes: 5 * mib, sessionWeak: true,
    parts: [{ part_number: 1, etag: '"etag"' }],
    status: 'uploading',
  });
});
test('complete retains local prepared file for same-day playback', () => {
  expect(
    videoUploadReducer(
      {
        ...EMPTY_VIDEO_UPLOAD,
        localUri: 'file:///retained.mp4',
        sizeBytes: 100,
        prepared: true,
      },
      { type: 'succeeded', attachmentId: 'attachment' },
    ),
  ).toMatchObject({
    status: 'uploaded',
    localUri: 'file:///retained.mp4',
    sizeBytes: 100,
  });
});
test.each([false, true])('expired PUT signature restarts after cleanup (already removed: %s)', async alreadyRemoved => {
  const remove = jest.fn(async () => {
    if (alreadyRemoved) throw new ApiError('backend', 'ATTACHMENT_NOT_FOUND', {status: 404, code: 'ATTACHMENT_NOT_FOUND'});
  });
  const complete = jest.fn(async (id: string) => ({ id }));
  const initiate = jest.fn(async () => ({ ...session, attachment_id: 'new' }));
  const put = jest
    .fn<
      NonNullable<
        import('../upload-runner').PreparedUploadDependencies['uploadParts']
      >
    >()
    .mockRejectedValueOnce(new PartUploadError(403))
    .mockResolvedValueOnce([{ part_number: 1, etag: 'fresh' }]);
  const saved: unknown[] = [];
  await expect(
    runPreparedVideoUpload(
      {
        localUri: 'file:///video',
        setLogId: 'set',
        sizeBytes: 100,
        signal: new AbortController().signal,
        session,
        parts: [],
        onSession: async (value) => {
          saved.push(value);
        },
        onPart: async () => {},
        onInitiated: () => {},
        onProgress: () => {},
      },
      {
        repository: { initiate, complete, abort: remove } as never,
        uploadParts: put,
      },
    ),
  ).resolves.toBe('new');
  expect(remove).toHaveBeenCalledWith('attachment');
  expect(saved).toEqual([null, { ...session, attachment_id: 'new' }]);
});
const mockFiles = new Map<string, number>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache/' } },
  Directory: class {
    uri: string;
    constructor(_base: unknown, name: string) {
      this.uri = `file:///cache/${name}`;
    }
    create() {}
  },
  File: class {
    uri: string;
    constructor(base: string | { uri: string }, name?: string) {
      this.uri = name
        ? `${typeof base === 'string' ? base : base.uri}/${name}`
        : String(base);
    }
    get size() {
      return mockFiles.get(this.uri) ?? 0;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    open() {
      return {
        offset: 0,
        readBytes: (size: number) => new Uint8Array(size),
        close() {},
      };
    }
    write(bytes: Uint8Array) {
      mockFiles.set(this.uri, bytes.length);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
  },
}));
const mockFetch = jest.fn<(...args: unknown[]) => Promise<unknown>>();
jest.mock('expo/fetch', () => ({
  fetch: (...args: unknown[]) => mockFetch(...args),
}));
const mockUploadAsync = jest.fn<() => Promise<unknown>>();
const mockCancelAsync = jest.fn(async () => {});
const mockCreateUploadTask = jest.fn((..._args: unknown[]) => ({
  uploadAsync: mockUploadAsync,
  cancelAsync: mockCancelAsync,
}));
jest.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  createUploadTask: (...args: unknown[]) => mockCreateUploadTask(...args),
}));
function startTwoPartUpload(options: Partial<import('../multipart').MultipartOptions> = {}) {
  mockFiles.clear();
  mockFiles.set('file:///source', 10 * 1024 * 1024);
  const tasks = [1, 2].map(part_number => {
    let finish!: (response: unknown) => void;
    let progress!: (data: { totalBytesSent: number }) => void;
    const response = new Promise(resolve => { finish = resolve; });
    const cancelAsync = jest.fn(async () => {});
    mockCreateUploadTask.mockImplementationOnce((...args: unknown[]) => {
      progress = args[3] as typeof progress;
      return { uploadAsync: jest.fn(() => response), cancelAsync };
    });
    return {
      cancelAsync,
      progress: (bytes: number) => progress({ totalBytesSent: bytes }),
      finish: (status = 200) => finish({ status, headers: { ETag: `etag-${part_number}` } }),
    };
  });
  const outcome = uploadFileParts('file:///source', [1, 2].map(part_number => ({
    part_number, url: `https://part/${part_number}`,
  })), {
    signal: new AbortController().signal,
    onProgress: () => {},
    concurrency: 2, ...options,
  }).catch((error: unknown) => error);
  return { tasks, outcome };
}

test('a part idle for 40 seconds succeeds while another part keeps making progress', async () => {
  jest.useFakeTimers();
  try {
    const { tasks, outcome } = startTwoPartUpload();
    for (const bytes of [10, 20, 30, 40]) {
      await jest.advanceTimersByTimeAsync(10_000);
      tasks[1].progress(bytes);
    }
    tasks.forEach(task => task.finish());
    expect(await outcome).toEqual([
      { part_number: 1, etag: 'etag-1' },
      { part_number: 2, etag: 'etag-2' },
    ]);
    tasks.forEach(task => expect(task.cancelAsync).not.toHaveBeenCalled());
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('30 seconds without progress on any part rejects with HTTP 408 and cancels both native tasks', async () => {
  jest.useFakeTimers();
  try {
    const { tasks, outcome } = startTwoPartUpload();
    await jest.advanceTimersByTimeAsync(29_999);
    tasks.forEach(task => expect(task.cancelAsync).not.toHaveBeenCalled());
    await jest.advanceTimersByTimeAsync(1);
    expect(await outcome).toBeInstanceOf(PartUploadError);
    expect(await outcome).toMatchObject({ status: 408 });
    tasks.forEach(task => expect(task.cancelAsync).toHaveBeenCalledTimes(1));
    expect([...mockFiles.keys()]).toEqual(['file:///source']);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('completing a part gives the remaining part 30 seconds before an idle timeout', async () => {
  jest.useFakeTimers();
  try {
    const { tasks, outcome } = startTwoPartUpload();
    await jest.advanceTimersByTimeAsync(20_000);
    tasks[0].finish();
    await jest.advanceTimersByTimeAsync(29_999);
    tasks.forEach(task => expect(task.cancelAsync).not.toHaveBeenCalled());
    await jest.advanceTimersByTimeAsync(1);
    expect(await outcome).toMatchObject({ status: 408 });
    expect(tasks[0].cancelAsync).not.toHaveBeenCalled();
    expect(tasks[1].cancelAsync).toHaveBeenCalledTimes(1);
    expect([...mockFiles.keys()]).toEqual(['file:///source']);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test.each(['ETag', 'etag', 'eTaG'])('PUT uploads the temporary URI without headers and returns %s', async (header) => {
  mockFiles.clear();
  mockFiles.set('file:///source', 350912);
  mockCreateUploadTask.mockClear();
  mockUploadAsync.mockReset().mockResolvedValue({
    status: 200, headers: { [header]: '"part-etag"' }, body: '',
  });
  mockFetch.mockRejectedValue(new Error("fetch failed: Call to function 'NativeRequest.start' has been rejected. Cannot cast value for field 'headers'"));
  await expect(uploadFileParts('file:///source', session.part_urls, {
    signal: new AbortController().signal,
    onProgress: () => {},
  })).resolves.toEqual([{ part_number: 1, etag: '"part-etag"' }]);
  expect(mockCreateUploadTask).toHaveBeenCalledWith(
    'https://part/1', expect.stringMatching(/^file:\/\/\/cache\/video-parts\/.+-1\.part$/),
    { httpMethod: 'PUT', uploadType: 0 }, expect.any(Function),
  );
  expect([...mockFiles.keys()]).toEqual(['file:///source']);
});
test.each(['success', 'delete', 'terminal'])(
  'temporary parts are reclaimed on %s and original survives',
  async (path) => {
    mockFiles.clear();
    mockFiles.set('file:///source', 100);
    const controller = new AbortController();
    mockUploadAsync.mockReset().mockImplementation(async () => {
      expect(
        [...mockFiles.keys()].some((uri) => uri.includes('video-parts')),
      ).toBe(true);
      if (path === 'delete') {
        controller.abort();
        throw new Error('aborted');
      }
      return {
        ok: path === 'success',
        status: path === 'success' ? 200 : 400,
        headers: { ETag: 'etag' }, body: '',
      };
    });
    const result = uploadFileParts('file:///source', session.part_urls, {
      signal: controller.signal,
      onProgress: () => {},
    });
    if (path === 'success')
      await expect(result).resolves.toEqual([{ part_number: 1, etag: 'etag' }]);
    else await expect(result).rejects.toBeDefined();
    expect(mockUploadAsync).toHaveBeenCalledTimes(1);
    expect([...mockFiles.keys()]).toEqual(['file:///source']);
  },
);
test('30 seconds without progress cancels the native task and rejects with HTTP 408', async () => {
  jest.useFakeTimers();
  try {
    mockFiles.clear();
    mockFiles.set('file:///source', 100);
    // Native cancellation can settle independently of uploadAsync.
    mockUploadAsync.mockReset().mockImplementation(() => new Promise(() => {}));
    mockCancelAsync.mockClear();
    const pending = uploadFileParts('file:///source', session.part_urls, {
      signal: new AbortController().signal,
      onProgress: () => {},
    });
    const outcome = pending.catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(29_999);
    expect(mockCancelAsync).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(mockCancelAsync).toHaveBeenCalledTimes(1);
    const error = await outcome;
    expect(error).toBeInstanceOf(PartUploadError);
    expect(error).toMatchObject({ status: 408 });
    expect([...mockFiles.keys()]).toEqual(['file:///source']);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
test('external abort cancels the native task and reclaims the temporary part', async () => {
  mockFiles.clear();
  mockFiles.set('file:///source', 100);
  mockUploadAsync.mockReset().mockImplementation(() => new Promise(() => {}));
  mockCancelAsync.mockClear();
  const controller = new AbortController();
  const pending = uploadFileParts('file:///source', session.part_urls, {
    signal: controller.signal,
    onProgress: () => {},
  });
  const outcome = pending.catch((error: unknown) => error);
  controller.abort();
  expect(mockCancelAsync).toHaveBeenCalledTimes(1);
  expect(await outcome).toBeInstanceOf(UploadCancelledError);
  expect([...mockFiles.keys()]).toEqual(['file:///source']);
});
test.each([199, 300, 403, 500])('HTTP %s rejects with PartUploadError and reclaims the part', async (status) => {
  mockFiles.clear();
  mockFiles.set('file:///source', 100);
  mockUploadAsync.mockReset().mockResolvedValue({ status, headers: {}, body: '' });
  const error = await uploadFileParts('file:///source', session.part_urls, {
    signal: new AbortController().signal,
    onProgress: () => {},
  }).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(PartUploadError);
  expect(error).toMatchObject({ status });
  expect([...mockFiles.keys()]).toEqual(['file:///source']);
});
test('a successful HTTP response without ETag still rejects and reclaims the part', async () => {
  mockFiles.clear();
  mockFiles.set('file:///source', 100);
  mockUploadAsync.mockReset().mockResolvedValue({ status: 200, headers: {}, body: '' });
  await expect(uploadFileParts('file:///source', session.part_urls, {
    signal: new AbortController().signal,
    onProgress: () => {},
  })).rejects.toThrow('Part response omitted ETag');
  expect([...mockFiles.keys()]).toEqual(['file:///source']);
});
test('cold resume sends only missing parts and persists retry window unchanged', async () => {
  const dispatch = useVideoUploadStore.getState().dispatch;
  const retry = {
    firstFailureAt: 1000,
    lastFailureAt: 61000,
    failureCount: 2,
    failure: 'network' as const,
  };
  dispatch('student', 'set', { type: 'waiting', retry });
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(useVideoUploadStore.getState().records['student:set'].retry).toEqual(
    retry,
  );
  mockFiles.clear();
  mockFiles.set('file:///source', 5 * 1024 * 1024 + 100);
  mockCreateUploadTask.mockClear();
  mockUploadAsync.mockReset().mockResolvedValue({
    ok: true,
    status: 200,
    headers: { ETag: 'etag-2' }, body: '',
  });
  const result = await uploadFileParts(
    'file:///source',
    [
      { part_number: 1, url: 'https://part/1' },
      { part_number: 2, url: 'https://part/2' },
    ],
    {
      signal: new AbortController().signal,
      onProgress: () => {},
      completedParts: [{ part_number: 1, etag: 'etag-1' }],
    },
  );
  expect(result).toEqual([
    { part_number: 1, etag: 'etag-1' },
    { part_number: 2, etag: 'etag-2' },
  ]);
  expect(mockCreateUploadTask.mock.calls.map((call) => call[0])).toEqual([
    'https://part/2',
  ]);
});
test('attach persists the numeric set-log request before lazy log creation', async () => {
  const logRequest = {
    plan_exercise_id: '11111111-1111-4111-8111-111111111111',
    logged_date: '2026-09-05',
    set_index: 0,
    weight_kg: '75',
    reps: 5,
    rpe: '8',
    completed: false,
    failed: false,
  };
  useVideoUploadStore.getState().dispatch('student', 'staged', {
    type: 'attach',
    source: {
      uri: 'file:///source',
      width: 720,
      height: 1280,
      durationMs: 30000,
      mimeType: 'video/mp4',
      fileName: null,
      codec: null,
      rotationDegrees: 0,
    },
    logRequest,
  });
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  await useVideoUploadStore.getState().hydrate();
  expect(
    useVideoUploadStore.getState().records['student:staged'],
  ).toMatchObject({ logRequest, setLogId: null });
});
test('cold resume reconciles a complete response lost before local success was persisted', async () => {
  const abort = jest.fn(async () => undefined);
  const repository = {
    initiate: jest.fn(),
    abort,
    complete: jest.fn(async () => {
      throw new ApiError('backend', 'UPLOAD_INVALID_STATE', { status: 409 });
    }),
    url: jest.fn(async () => ({ url: 'https://ready/video', expires_in: 900 })),
  };
  await expect(
    runPreparedVideoUpload(
      {
        localUri: 'file:///source',
        setLogId: 'set',
        sizeBytes: 100,
        session,
        signal: new AbortController().signal,
        onInitiated: () => {},
        onProgress: () => {},
        onSession: async () => {},
      },
      {
        repository: repository as never,
        uploadParts: async () => [{ part_number: 1, etag: 'etag' }],
      },
    ),
  ).resolves.toBe('attachment');
  expect(abort).not.toHaveBeenCalled();
});
test('5 MiB chunks use at most three PUTs concurrently', async () => {
  mockFiles.clear();
  mockFiles.set('file:///source', 3 * 5 * 1024 * 1024 + 100);
  const releases: (() => void)[] = [];
  mockUploadAsync.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        releases.push(() =>
          resolve({ ok: true, status: 200, headers: { ETag: 'etag' }, body: '' }),
        );
      }),
  );
  const pending = uploadFileParts(
    'file:///source',
    [1, 2, 3, 4].map((part_number) => ({
      part_number,
      url: `https://part/${part_number}`,
    })),
    {
      signal: new AbortController().signal,
      onProgress: () => {},
    },
  );
  expect(releases).toHaveLength(3);
  expect([...mockFiles.values()]).toEqual([
    15728740, 5242880, 5242880, 5242880,
  ]);
  releases[0]();
  for (let tick = 0; tick < 6; tick++) await Promise.resolve();
  expect(releases).toHaveLength(4);
  expect([...mockFiles.values()]).toContain(100);
  releases.slice(1).forEach((release) => release());
  await expect(pending).resolves.toHaveLength(4);
  expect([...mockFiles.keys()]).toEqual(['file:///source']);
});


test('a part with increasing byte progress can finish after more than 60 seconds', async () => {
  jest.useFakeTimers();
  try {
    mockFiles.clear();
    mockFiles.set('file:///source', 100);
    mockCreateUploadTask.mockClear();
    mockCancelAsync.mockClear();
    let finish!: (response: unknown) => void;
    mockUploadAsync.mockReset().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const pending = uploadFileParts('file:///source', session.part_urls, {
      signal: new AbortController().signal,
      onProgress: () => {},
    }).catch((error: unknown) => error);
    for (const totalBytesSent of [20, 40, 60, 80]) {
      await jest.advanceTimersByTimeAsync(20_000);
      const progress = mockCreateUploadTask.mock.calls[0][3] as
        ((data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void) | undefined;
      progress?.({ totalBytesSent, totalBytesExpectedToSend: 100 });
    }
    finish({ status: 200, headers: { ETag: 'slow-etag' }, body: '' });
    expect(await pending).toEqual([{ part_number: 1, etag: 'slow-etag' }]);
    expect(mockCancelAsync).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});


test('a part still times out at ten minutes despite continuing byte progress', async () => {
  jest.useFakeTimers();
  try {
    mockFiles.clear();
    mockFiles.set('file:///source', 100);
    mockCreateUploadTask.mockClear();
    mockCancelAsync.mockClear();
    mockUploadAsync.mockReset().mockImplementation(() => new Promise(() => {}));
    const outcome = uploadFileParts('file:///source', session.part_urls, {
      signal: new AbortController().signal,
      onProgress: () => {},
    }).catch((error: unknown) => error);
    const progress = mockCreateUploadTask.mock.calls[0][3] as
      (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void;
    for (let bytes = 1; bytes <= 29; bytes++) {
      await jest.advanceTimersByTimeAsync(20_000);
      progress({ totalBytesSent: bytes, totalBytesExpectedToSend: 100 });
    }
    await jest.advanceTimersByTimeAsync(19_999);
    expect(mockCancelAsync).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(mockCancelAsync).toHaveBeenCalledTimes(1);
    expect(await outcome).toMatchObject({ status: 408 });
    expect([...mockFiles.keys()]).toEqual(['file:///source']);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});


test('byte progress includes resumed parts and all active parts with a shorter final part', async () => {
    mockFiles.clear();
  mockFiles.set('file:///source', 12 * mib);
  mockCreateUploadTask.mockClear();
  const releases: ((response: unknown) => void)[] = [];
  mockUploadAsync.mockReset().mockImplementation(() => new Promise(resolve => { releases.push(resolve); }));
  const onProgress = jest.fn();
  const pending = uploadFileParts('file:///source', [1, 2, 3].map(part_number => ({
    part_number, url: `https://part/${part_number}`,
  })), {
    signal: new AbortController().signal,
    completedParts: [{ part_number: 1, etag: 'saved' }],
    onProgress,
  });
  const progress = mockCreateUploadTask.mock.calls.map(call => call[3] as
    (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void);
  try {
    expect(onProgress).toHaveBeenLastCalledWith(5 / 12);
    progress[0]({ totalBytesSent: mib, totalBytesExpectedToSend: 5 * mib });
    expect(onProgress).toHaveBeenLastCalledWith(0.5);
    progress[1]({ totalBytesSent: mib, totalBytesExpectedToSend: 2 * mib });
    expect(onProgress).toHaveBeenLastCalledWith(7 / 12);
    releases[1]({ status: 200, headers: { ETag: 'last' } });
    for (let tick = 0; tick < 6; tick++) await Promise.resolve();
    expect(onProgress).toHaveBeenLastCalledWith(8 / 12);
  } finally {
    releases.forEach(release => release({ status: 200, headers: { ETag: 'etag' } }));
    await pending;
  }
  expect(onProgress).toHaveBeenLastCalledWith(1);
});


test('repeated or regressing byte counts do not postpone the idle timeout', async () => {
  jest.useFakeTimers();
  try {
    mockFiles.clear();
    mockFiles.set('file:///source', 100);
    mockCreateUploadTask.mockClear();
    mockCancelAsync.mockClear();
    mockUploadAsync.mockReset().mockImplementation(() => new Promise(() => {}));
    const onProgress = jest.fn();
    const outcome = uploadFileParts('file:///source', session.part_urls, {
      signal: new AbortController().signal, onProgress,
    }).catch((error: unknown) => error);
    const progress = mockCreateUploadTask.mock.calls[0][3] as
      (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void;
    await jest.advanceTimersByTimeAsync(20_000);
    progress({ totalBytesSent: 40, totalBytesExpectedToSend: 100 });
    await jest.advanceTimersByTimeAsync(29_999);
    progress({ totalBytesSent: 40, totalBytesExpectedToSend: 100 });
    progress({ totalBytesSent: 20, totalBytesExpectedToSend: 100 });
    expect(onProgress).toHaveBeenLastCalledWith(0.4);
    expect(mockCancelAsync).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(mockCancelAsync).toHaveBeenCalledTimes(1);
    expect(await outcome).toMatchObject({ status: 408 });
    progress({ totalBytesSent: 80, totalBytesExpectedToSend: 100 });
    expect(onProgress).toHaveBeenLastCalledWith(0.4);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test.each([
  ['failed', 'network', 'waiting'],
  ['waiting', 'network', 'waiting'],
  ['failed', 'deterministic', 'failed'],
  ['uploaded', 'network', 'uploaded'],
])(
  'upgrades a v1 %s record with %s history to %s before first render',
  async (status, failure, expected) => {
    resetVideoUploadStoreForTests();
    await AsyncStorage.setItem(
      'training.videoUploads.v1',
      JSON.stringify({
        version: 1,
        records: {
          'alice:set': {
            ...EMPTY_VIDEO_UPLOAD,
            session,
            status,
            retry: { firstFailureAt: 1, lastFailureAt: 2, failureCount: 6, failure },
          },
        },
      }),
    );
    await useVideoUploadStore.getState().hydrate();
    expect(useVideoUploadStore.getState().records['alice:set']).toMatchObject({
      status: expected,
      session,
    });
  },
);

test('training upload persists a successful sibling after another PUT fails', async () => {
  const confirmed = jest.fn(async () => {});
  const { tasks, outcome } = startTwoPartUpload({ trainingUpload: true, onPart: confirmed });
  tasks[0].finish(503);
  for (let tick = 0; tick < 8; tick++) await Promise.resolve();
  expect(tasks[1].cancelAsync).not.toHaveBeenCalled();
  tasks[1].finish();
  expect(await outcome).toMatchObject({ status: 503 });
  expect(confirmed).toHaveBeenCalledWith({ part_number: 2, etag: 'etag-2' });
});

test.each([
  [6 * mib, false, 5, 2, 3],
  [200 * mib, true, 1, 200, 1],
  [200 * mib + 1, true, 2, 101, 1],
  [401 * mib, true, 3, 134, 1],
  [800 * mib, true, 4, 200, 1],
  [820 * mib, true, 5, 164, 1],
  [1000 * mib, false, 5, 200, 3],
])('upload %i bytes, weak=%s requests legal parts and independent concurrency', async (sizeBytes, weakNetwork, chunk, count, concurrency) => {
  const initiate = jest.fn(async () => session);
  const put = jest.fn(async () => [{ part_number: 1, etag: 'tag' }]);
  await runPreparedVideoUpload({
    localUri: 'file:///video', sizeBytes, weakNetwork, setLogId: '10000000-0000-4000-8000-000000000000',
    signal: new AbortController().signal, onInitiated: () => {}, onProgress: () => {},
  }, {
    repository: { initiate, complete: async () => ({ id: 'v' }), abort: async () => {} } as never,
    uploadParts: put,
  });
  expect(initiate).toHaveBeenCalledWith(expect.objectContaining({ part_count: count }));
  expect(UploadInitiateRequestSchema.safeParse(initiate.mock.calls[0].at(0)).success).toBe(true);
  expect(put).toHaveBeenCalledWith('file:///video', session.part_urls,
    expect.objectContaining({ concurrency, partBytes: chunk * mib }));
});

test('only set videos get the 1000 MiB budget', () => {
  const valid = (kind: string, size_bytes: number) => UploadInitiateRequestSchema.safeParse({
    kind, size_bytes, content_type: 'video/mp4', part_count: 200,
  }).success;
  expect(valid('set_video', 1000 * mib + 1)).toBe(false);
  for (const kind of ['chat_video', 'onboarding_video']) expect(valid(kind, 200 * mib + 1)).toBe(false);
});

test('at 15 seconds slow bytes request low video; restored ETags and zero-byte windows do not', async () => {
  jest.useFakeTimers();
  try {
    const { tasks, outcome } = startTwoPartUpload({ trainingUpload: true, sampleSpeed: true });
    await jest.advanceTimersByTimeAsync(15000);
    expect(tasks[0].cancelAsync).not.toHaveBeenCalled();
    tasks[0].progress(10000);
    await jest.advanceTimersByTimeAsync(15000);
    expect(await outcome).toBeInstanceOf(SwitchToLowVideo);
    expect(tasks[0].cancelAsync).toHaveBeenCalledTimes(1);
    expect(tasks[1].cancelAsync).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

// At 100 kbps the first window sends 187,500 bytes and another 120s sends 1,500,000.
test.each([
  { command: 'cmd=slow&value=on', sampleSpeed: true, size: 1_687_501, switches: true },
  { command: 'cmd=slow&value=on', sampleSpeed: true, size: 1_687_500, switches: false },
  { command: 'cmd=slow&value=off', sampleSpeed: true, size: 1_687_501, switches: false },
  { command: 'cmd=clear', sampleSpeed: true, size: 1_687_501, switches: false },
  { command: 'cmd=slow&value=on', sampleSpeed: false, size: 1_687_501, switches: false },
])('$command, sampleSpeed=$sampleSpeed, $size bytes, switches at the first 15-second sample: $switches', async ({
  command, sampleSpeed, size, switches,
}) => {
  jest.useFakeTimers();
  const uninstall = installUploadDebug(jest.fn(), async () => {}, jest.fn(), jest.fn(), async () => '');
  const send = (query: string) => redirectSystemPath({ path: 'meetpr://dev-122?' + query, initial: false });
  const controller = new AbortController();
  try {
    send('cmd=slow&value=on');
    send(command);
    mockFiles.set('file:///source', size);
    let finish!: (value: unknown) => void;
    mockUploadAsync.mockReset().mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const outcome = uploadFileParts('file:///source', session.part_urls, {
      signal: controller.signal, sampleSpeed, onProgress: () => {},
    }).catch((error: unknown) => error);
    const settled = jest.fn();
    void outcome.then(settled);
    const delayed = sampleSpeed && command === 'cmd=slow&value=on';
    expect(mockUploadAsync).toHaveBeenCalledTimes(delayed ? 0 : 1);
    await jest.advanceTimersByTimeAsync(14_999);
    expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    if (switches) {
      expect(settled).toHaveBeenCalledWith(expect.any(SwitchToLowVideo));
      expect(mockUploadAsync).not.toHaveBeenCalled();
    } else {
      if (delayed) {
        await jest.advanceTimersByTimeAsync(4_999);
        expect(mockUploadAsync).not.toHaveBeenCalled();
        await jest.advanceTimersByTimeAsync(1);
      }
      expect(mockUploadAsync).toHaveBeenCalledTimes(1);
      finish({ status: 200, headers: { ETag: 'etag' } });
      expect(await outcome).toEqual([{ part_number: 1, etag: 'etag' }]);
    }
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    controller.abort();
    send('cmd=clear');
    uninstall?.();
    jest.useRealTimers();
  }
});

test.each([
  [undefined, undefined, 5, 3],
  [mib, undefined, 1, 1],
  [3 * mib, true, 3, 1],
  [5 * mib, true, 5, 1],
  [5 * mib, false, 5, 3],
])('resume with saved bytes %s and weak flag %s keeps the session boundaries', async (sessionPartBytes, sessionWeak, chunk, concurrency) => {
  const put = jest.fn(async () => [{part_number:1,etag:'tag'}]);
  const initiate = jest.fn();
  await runPreparedVideoUpload({
    localUri: 'file:///video', setLogId:'set', sizeBytes: 2*1024*1024, signal: new AbortController().signal,
    session, sessionPartBytes, sessionWeak, weakNetwork: true, onInitiated:()=>{}, onProgress:()=>{},
  }, { repository: { initiate, abort:async()=>{}, complete:async()=>({id:'video'}) } as never, uploadParts:put });
  expect(initiate).not.toHaveBeenCalled();
  expect(put).toHaveBeenCalledWith('file:///video',session.part_urls,expect.objectContaining({partBytes:chunk * mib, concurrency}));
});

test.each([
  { file: 'normal', resume: false, changed: true },
  { file: 'low', resume: true, changed: true },
  { file: 'clean', resume: true, changed: false },
  { file: 'unsupported', resume: true, changed: null },
  { file: 'error', resume: false, changed: 'error' },
])('awaits location removal before uploading $file video', async ({ file, resume, changed }) => {
  const uri = `file:///files/training-videos/${file}.mp4`;
  const events: string[] = [];
  const stripVideoLocation = jest.fn(async (path: string, inspectOnly: boolean) => {
    await Promise.resolve();
    events.push(inspectOnly ? 'inspect ' + path : 'strip ' + path);
    if (changed === 'error') throw new Error('private file information');
    return changed;
  });
  const native = jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ stripVideoLocation });
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const saved = [{ part_number: 1, etag: 'old' }];
  const current = { ...session, part_urls: [...session.part_urls, { part_number: 2, url: 'https://part/2' }] };
  const persist = jest.fn(async () => { events.push('session'); });
  try {
    const result = await runPreparedVideoUpload({
      localUri: uri, setLogId: 'set', sizeBytes: 6 * 1024 * 1024, signal: new AbortController().signal,
      session: resume ? current : null, parts: resume ? saved : [],
      onSession: persist, onInitiated: () => {}, onProgress: () => {},
    }, {
      repository: { initiate: async () => current, complete: async () => ({ id: 'video' }) } as never,
      uploadParts: async (source, _, options) => {
        events.push('upload ' + source);
        expect(options.completedParts).toEqual(resume && changed !== true ? saved : []);
        return [{ part_number: 1, etag: 'new' }, { part_number: 2, etag: 'second' }];
      },
    });
    expect(result).toBe('video');
    const beforeUpload = !resume ? ['strip ' + uri, 'session']
      : changed === true ? ['inspect ' + uri, 'session', 'strip ' + uri]
      : ['inspect ' + uri];
    expect(events).toEqual([...beforeUpload, 'upload ' + uri]);
    if (changed === 'error' || changed === null) expect(warn).toHaveBeenCalledWith('[pv22] Video location removal skipped');
  } finally {
    native.mockRestore();
    warn.mockRestore();
  }
});

test('CN withdrawal cancels native multipart PUTs even before the manager unmounts', async () => {
  const track = jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  const { tasks, outcome } = startTwoPartUpload({ trainingUpload: true });
  try {
    await withdrawPrivacyNotice();
    for (const task of tasks) expect(task.cancelAsync).toHaveBeenCalledTimes(1);
    expect(await outcome).toBeInstanceOf(UploadCancelledError);
  } finally {
    tasks.forEach(task => task.finish());
    track.restore();
  }
});
