import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { AppState, type AppStateStatus } from 'react-native';

import * as buildTrack from '@/config/build-track';
import { withdrawPrivacyNotice } from '../client';
import { operationId, studentAction } from '../student-action';
import { LEGAL_VERSION } from '../legal';
import { setLocaleOverride, type Locale } from '@/i18n';
import { getAccessToken } from '@/api/token-store';

import {
  ANALYTICS_DEFERRED_EVENT_IDS_KEY,
  ANALYTICS_OVERSIZE_STRIKES_KEY,
  LEGAL_ACCEPTED_VERSION_KEY,
  ANALYTICS_QUEUE_KEY,
  ANALYTICS_FLUSH_INTERVAL_MS,
  ANALYTICS_MAX_REQUEST_BYTES,
  ANALYTICS_RETRY_DELAYS_MS,
  ANALYTICS_SESSION_TIMEOUT_MS,
  AnalyticsEvent,
  type AnalyticsEventEnvelope,
  AnalyticsQueue,
  AnalyticsScreen,
  configure,
  confirmPrivacyNotice,
  createBatchEnvelope,
  EventFlusher,
  fnv1a64,
  flushNow,
  getOrCreateAnonId,
  isPrivacyNoticeConfirmed,
  persistPrivacyNoticeConfirmation,
  isSampledIn,
  resetAnalyticsForTests,
  samplingBucket,
  track,
} from '..';

jest.mock('@react-native-async-storage/async-storage', () => {
  // Jest hoists this factory before the imported `jest` binding is initialized.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-async-storage/async-storage/jest/async-storage-mock');
});
jest.mock('@react-native-community/netinfo', () => {
  // Jest hoists this factory before the imported `jest` binding is initialized.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-community/netinfo/jest/netinfo-mock');
});
jest.mock('@/api/token-store', () => ({
  getAccessToken: jest.fn(),
}));

const mockedStorage = jest.mocked(AsyncStorage);
const mockedNetInfo = jest.mocked(NetInfo);
const mockedGetAccessToken = jest.mocked(getAccessToken);
const storedValues = new Map<string, string>();

function event(
  sequence: number,
  overrides: Partial<AnalyticsEventEnvelope> = {},
): AnalyticsEventEnvelope {
  return {
    event_id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    session_id: '10000000-0000-4000-8000-000000000000',
    seq: sequence,
    name: AnalyticsEvent.AppOpen,
    props: { cold: true },
    schema_version: 1,
    ts_client: '2026-07-19T12:00:00.000Z',
    ...overrides,
  };
}

function response(status: number, body: unknown = {}): Response {
  return {
    status,
    json: async () => body,
  } as Response;
}

type FlusherOverrides = Partial<ConstructorParameters<typeof EventFlusher>[0]>;

function makeFlusher(
  queue: AnalyticsQueue,
  fetchImplementation: typeof fetch,
  overrides: FlusherOverrides = {},
): EventFlusher {
  return new EventFlusher({
    queue,
    baseUrl: 'https://example.com',
    anonId: '20000000-0000-4000-8000-000000000000',
    appVersion: '1.0.0',
    build: '10',
    privacyGateOpen: true,
    fetch: fetchImplementation,
    makeClientError: (code) =>
      event(999, {
        name: AnalyticsEvent.ClientError,
        props: { domain: 'network', code, screen: AnalyticsScreen.Dashboard },
      }),
    ...overrides,
  });
}

async function resolveConfig(flusher: EventFlusher): Promise<void> {
  await flusher.fetchConfig();
}

beforeEach(async () => {
  storedValues.clear();
  mockedStorage.getItem.mockImplementation(async (key) => storedValues.get(key) ?? null);
  mockedStorage.setItem.mockImplementation(async (key, value) => {
    storedValues.set(key, value);
  });
  mockedStorage.removeItem.mockImplementation(async (key) => {
    storedValues.delete(key);
  });
  mockedGetAccessToken.mockResolvedValue(null);
});

afterEach(() => {
  setLocaleOverride(null);
  resetAnalyticsForTests();
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test('upgrading from the December 1 policy requires consent again', async () => {
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, '2026-12-01');
  expect(await isPrivacyNoticeConfirmed()).toBe(false);

  await persistPrivacyNoticeConfirmation();
  expect(storedValues.get(LEGAL_ACCEPTED_VERSION_KEY)).toBe(LEGAL_VERSION);
  expect(await isPrivacyNoticeConfirmed()).toBe(true);
});

test('batch envelope has the exact wire shape and an explicit android platform', () => {
  expect(
    createBatchEnvelope(
      {
        anon_id: 'anon-id',
        app_version: '1.2.3',
        build: '42',
      },
      [event(0)],
    ),
  ).toEqual({
    anon_id: 'anon-id',
    app_version: '1.2.3',
    build: '42',
    platform: 'android',
    events: [event(0)],
  });
});

test('413 recursively bisects a multi-event batch until acknowledged', async () => {
  const queue = new AnalyticsQueue();
  await Promise.all([0, 1, 2, 3].map((sequence) => queue.enqueue(event(sequence))));
  const postedBatchSizes: number[] = [];
  const fetchImplementation = jest.fn<typeof fetch>(async (input, init) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    const events = (JSON.parse(String(init?.body)) as { events: unknown[] }).events;
    postedBatchSizes.push(events.length);
    return response(events.length > 1 ? 413 : 204);
  });
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);

  await flusher.flush();

  expect(postedBatchSizes).toEqual([4, 2, 1, 1, 2, 1, 1]);
  expect(await queue.count()).toBe(0);
});

test('429 uses the exact retry backoff sequence and retains an unacknowledged event', async () => {
  jest.useFakeTimers();
  const queue = new AnalyticsQueue();
  await queue.enqueue(event(0));
  const delays: number[] = [];
  let postAttempts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    postAttempts += 1;
    return response(429);
  });
  const flusher = makeFlusher(queue, fetchImplementation, {
    sleep: (milliseconds) => {
      delays.push(milliseconds);
      return new Promise((resolve) => setTimeout(resolve, milliseconds));
    },
  });
  await resolveConfig(flusher);

  const flush = flusher.flush();
  await jest.runAllTimersAsync();
  await flush;

  expect(delays).toEqual(ANALYTICS_RETRY_DELAYS_MS);
  expect(postAttempts).toBe(5);
  expect(await queue.count()).toBe(1);
});

describe('FNV-1a sampling', () => {
  test('matches the standard FNV vector and the iOS UUID bucket golden value', () => {
    expect(fnv1a64('hello')).toBe(0xa430d84680aabd0bn);
    const anonId = '550e8400-e29b-41d4-a716-446655440000';

    // Cross-platform golden vector: iOS UUID.uuidString hashes the normalized
    // uppercase UTF-8 bytes and places this UUID in bucket 6392 / 10_000.
    expect(samplingBucket(anonId)).toBe(6_392);
    expect(isSampledIn(anonId, 0.6392)).toBe(false);
    expect(isSampledIn(anonId, 0.6393)).toBe(true);
    expect(isSampledIn(anonId.toUpperCase(), 0.6393)).toBe(true);
  });
});

test('a closed privacy gate never sends queued events', async () => {
  const queue = new AnalyticsQueue();
  await queue.enqueue(event(0));
  let posts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    posts += 1;
    return response(204);
  });
  const flusher = makeFlusher(queue, fetchImplementation, {
    privacyGateOpen: false,
  });
  await resolveConfig(flusher);

  await flusher.flush();

  expect(posts).toBe(0);
  expect(await queue.count()).toBe(1);
});

test('the AsyncStorage queue survives a new queue instance', async () => {
  const firstQueue = new AnalyticsQueue();
  await firstQueue.enqueue(event(0));
  await firstQueue.enqueue(event(1));

  const reloadedQueue = new AnalyticsQueue();

  expect(await reloadedQueue.peek()).toEqual([event(0), event(1)]);
});

test('queue storage validates each element and drops malformed JSON records', async () => {
  storedValues.set(
    ANALYTICS_QUEUE_KEY,
    JSON.stringify([event(0), null, { ...event(1), seq: -1 }, { arbitrary: true }]),
  );

  expect(await new AnalyticsQueue().peek()).toEqual([event(0)]);
});

test('corrupt auxiliary indexes degrade alone and never drop queued events', async () => {
  storedValues.set(ANALYTICS_QUEUE_KEY, JSON.stringify([event(0)]));
  storedValues.set(ANALYTICS_DEFERRED_EVENT_IDS_KEY, '{not json');
  storedValues.set(ANALYTICS_OVERSIZE_STRIKES_KEY, '[[broken');

  const queue = new AnalyticsQueue();
  expect(await queue.peek()).toEqual([event(0)]);
  expect(await queue.count()).toBe(1);
});

test('anon_id is generated once and reused for the installation', async () => {
  const uuidFactory = jest
    .fn<() => string>()
    .mockReturnValueOnce('40000000-0000-4000-8000-000000000000')
    .mockReturnValueOnce('unexpected-second-id');

  expect(await getOrCreateAnonId(mockedStorage, uuidFactory)).toBe(
    '40000000-0000-4000-8000-000000000000',
  );
  expect(await getOrCreateAnonId(mockedStorage, uuidFactory)).toBe(
    '40000000-0000-4000-8000-000000000000',
  );
  expect(uuidFactory).toHaveBeenCalledTimes(1);
});

test('a local single event over 1 MiB is replaced by client_error without a request', async () => {
  const queue = new AnalyticsQueue();
  await queue.enqueue(
    event(0, {
      props: { payload: '测'.repeat(ANALYTICS_MAX_REQUEST_BYTES) },
    }),
  );
  let posts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    posts += 1;
    return response(204);
  });
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);

  await flusher.flush();

  expect(posts).toBe(0);
  expect((await queue.peek()).map(({ name }) => name)).toEqual([
    AnalyticsEvent.ClientError,
  ]);
});

test('a server-side single-event 413 is persistently isolated from later flushes', async () => {
  const queue = new AnalyticsQueue();
  const blocked = event(0);
  const following = event(1);
  await queue.enqueue(blocked);
  await queue.enqueue(following);
  const postedIds: string[][] = [];
  let followingAttempts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input, init) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    const events = (JSON.parse(String(init?.body)) as {
      events: AnalyticsEventEnvelope[];
    }).events;
    postedIds.push(events.map(({ event_id }) => event_id));
    if (events.length > 1 || events[0].event_id === blocked.event_id) {
      return response(413);
    }
    followingAttempts += 1;
    return response(followingAttempts === 1 ? 400 : 204);
  });
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);

  // Flush 1: bisect; blocked takes strike 1 (single request, no same-flush
  // retries) and is re-queued at the tail.
  await flusher.flush();
  expect(postedIds).toEqual([
    [blocked.event_id, following.event_id],
    [blocked.event_id],
    [following.event_id],
  ]);
  expect((await queue.peek()).map(({ event_id }) => event_id)).toEqual([
    following.event_id,
    blocked.event_id,
  ]);

  // Flush 2 (fresh queue instance = restart): strike 2 isolates blocked.
  const reloadedQueue = new AnalyticsQueue();
  const nextFlusher = makeFlusher(reloadedQueue, fetchImplementation);
  await resolveConfig(nextFlusher);
  await nextFlusher.flush();
  expect(JSON.parse(storedValues.get(ANALYTICS_DEFERRED_EVENT_IDS_KEY) ?? '[]')).toEqual([
    blocked.event_id,
  ]);

  // Flush 3: the poisoned event is never selected again; following drains.
  const countBeforeFinalFlush = postedIds.length;
  await nextFlusher.flush();
  await nextFlusher.flush();
  const finalPosts = postedIds.slice(countBeforeFinalFlush);
  expect(finalPosts.every((ids) => !ids.includes(blocked.event_id))).toBe(true);
  expect(await reloadedQueue.peek()).toEqual([]);
  expect(await reloadedQueue.count()).toBe(1);
});

test('flush truncates a batch at 50 events', async () => {
  const queue = new AnalyticsQueue();
  for (let sequence = 0; sequence < 51; sequence += 1) {
    await queue.enqueue(event(sequence));
  }
  const postedBatchSizes: number[] = [];
  const fetchImplementation = jest.fn<typeof fetch>(async (input, init) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    postedBatchSizes.push(
      (JSON.parse(String(init?.body)) as { events: unknown[] }).events.length,
    );
    return response(204);
  });
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);

  await flusher.flush();

  expect(postedBatchSizes).toEqual([50]);
  expect(await queue.peek()).toEqual([event(50)]);
});

test('the 30-second periodic trigger flushes, while enqueue itself does not', async () => {
  jest.useFakeTimers();
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  let posts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    posts += 1;
    return response(204);
  });
  await configure({ fetch: fetchImplementation });

  await track(AnalyticsEvent.AppOpen, { cold: true });
  expect(posts).toBe(0);
  await jest.advanceTimersByTimeAsync(ANALYTICS_FLUSH_INTERVAL_MS - 1);
  expect(posts).toBe(0);
  await jest.advanceTimersByTimeAsync(1);
  expect(posts).toBe(1);
});

test('an unreachable-to-reachable network edge triggers a flush', async () => {
  jest.useFakeTimers();
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  let networkListener: ((state: NetInfoState) => void) | undefined;
  mockedNetInfo.addEventListener.mockImplementation((listener) => {
    networkListener = listener;
    return jest.fn();
  });
  let markPostStarted: (() => void) | undefined;
  const postStarted = new Promise<void>((resolve) => {
    markPostStarted = resolve;
  });
  let posts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    posts += 1;
    markPostStarted?.();
    return response(204);
  });
  await configure({ fetch: fetchImplementation });
  await track(AnalyticsEvent.AppOpen, { cold: true });

  networkListener?.({ isConnected: false, isInternetReachable: false } as NetInfoState);
  networkListener?.({ isConnected: true, isInternetReachable: true } as NetInfoState);
  await postStarted;

  expect(posts).toBe(1);
});

test('configured batches read the current stored access token for the request header', async () => {
  jest.useFakeTimers();
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  mockedGetAccessToken.mockResolvedValue('stored-access-token');
  let postHeaders: HeadersInit | undefined;
  const fetchImplementation = jest.fn<typeof fetch>(async (input, init) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    postHeaders = init?.headers;
    return response(204);
  });
  await configure({ owner: () => 'student-A:login1', fetch: fetchImplementation });
  await track(AnalyticsEvent.AppOpen, { cold: true });

  await confirmPrivacyNotice({ waitForFlush: true });

  expect(mockedGetAccessToken).toHaveBeenCalled();
  expect(postHeaders).toMatchObject({
    authorization: 'Bearer stored-access-token',
  });
});

test('5xx uses the full backoff sequence while a non-retry status is attempted once', async () => {
  jest.useFakeTimers();
  const retryQueue = new AnalyticsQueue();
  await retryQueue.enqueue(event(0));
  const delays: number[] = [];
  let retryPosts = 0;
  const retryFetch = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    retryPosts += 1;
    return response(503);
  });
  const retryFlusher = makeFlusher(retryQueue, retryFetch, {
    sleep: (milliseconds) => {
      delays.push(milliseconds);
      return new Promise((resolve) => setTimeout(resolve, milliseconds));
    },
  });
  await resolveConfig(retryFlusher);

  const retryFlush = retryFlusher.flush();
  await jest.runAllTimersAsync();
  await retryFlush;

  expect(delays).toEqual(ANALYTICS_RETRY_DELAYS_MS);
  expect(retryPosts).toBe(5);
  await retryQueue.clear();

  const nonRetryQueue = new AnalyticsQueue();
  await nonRetryQueue.enqueue(event(1));
  let nonRetryPosts = 0;
  const nonRetryFetch = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    nonRetryPosts += 1;
    return response(422);
  });
  const nonRetryFlusher = makeFlusher(nonRetryQueue, nonRetryFetch);
  await resolveConfig(nonRetryFlusher);
  await nonRetryFlusher.flush();

  expect(nonRetryPosts).toBe(1);
  expect(await nonRetryQueue.count()).toBe(1);
});

test.each([200, 201, 400])('only 204 dequeues events, not status %i', async (status) => {
  const queue = new AnalyticsQueue();
  await queue.enqueue(event(status));
  const fetchImplementation = jest.fn<typeof fetch>(async (input) =>
    String(input).endsWith('/events/config')
      ? response(200, { enabled: true, sample_rate: 1 })
      : response(status),
  );
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);

  await flusher.flush();

  expect(await queue.count()).toBe(1);
});

test('204 dequeues acknowledged events', async () => {
  const queue = new AnalyticsQueue();
  await queue.enqueue(event(0));
  const fetchImplementation = jest.fn<typeof fetch>(async (input) =>
    String(input).endsWith('/events/config')
      ? response(200, { enabled: true, sample_rate: 1 })
      : response(204),
  );
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);
  await flusher.flush();

  expect(await queue.count()).toBe(0);
});

test('concurrent flush calls share one in-flight request', async () => {
  const queue = new AnalyticsQueue();
  await queue.enqueue(event(0));
  let resolvePost: ((value: Response) => void) | undefined;
  let markPostStarted: (() => void) | undefined;
  const postStarted = new Promise<void>((resolve) => {
    markPostStarted = resolve;
  });
  let posts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      return response(200, { enabled: true, sample_rate: 1 });
    }
    posts += 1;
    markPostStarted?.();
    return new Promise<Response>((resolve) => {
      resolvePost = resolve;
    });
  });
  const flusher = makeFlusher(queue, fetchImplementation);
  await resolveConfig(flusher);

  const first = flusher.flush();
  const second = flusher.flush();
  await postStarted;
  expect(first).toBe(second);
  expect(posts).toBe(1);
  resolvePost?.(response(204));
  await Promise.all([first, second]);
  expect(await queue.count()).toBe(0);
});

test('privacy confirmation enables future events only and never allocates an installation id before consent', async () => {
  jest.useFakeTimers();
  let configGets = 0;
  let posts = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async (input) => {
    if (String(input).endsWith('/events/config')) {
      configGets += 1;
      return response(200, { enabled: true, sample_rate: 1 });
    }
    posts += 1;
    return response(204);
  });
  const configured = await configure({ fetch: fetchImplementation });

  await track(AnalyticsEvent.AppOpen, { cold: true });
  await jest.advanceTimersByTimeAsync(ANALYTICS_FLUSH_INTERVAL_MS);
  expect(configured.privacyNoticeConfirmed).toBe(false);
  expect(configGets).toBe(0);
  expect(storedValues.size).toBe(0);
  expect(posts).toBe(0);

  await confirmPrivacyNotice({ waitForFlush: true });

  expect(storedValues.get(LEGAL_ACCEPTED_VERSION_KEY)).toBe(LEGAL_VERSION);
  expect(posts).toBe(0);
  await track(AnalyticsEvent.AppOpen, { cold: true });
  await flushNow();
  expect(posts).toBe(1);
});

test('config failure is fail-open and collection continues', async () => {
  jest.useFakeTimers();
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  let calls = 0;
  const fetchImplementation = jest.fn<typeof fetch>(async () => {
    calls += 1;
    if (calls === 1) {
      throw new Error('config unavailable');
    }
    return response(204);
  });

  const configured = await configure({ fetch: fetchImplementation });
  await track(AnalyticsEvent.AppOpen, { cold: true });
  await jest.advanceTimersByTimeAsync(ANALYTICS_FLUSH_INTERVAL_MS);

  expect(configured.enabled).toBe(true);
  expect(calls).toBe(2);
});

test('30-minute background boundary resets session and seq, while shorter gaps preserve both', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-07-19T12:00:00.000Z'));
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  let appStateListener: ((state: AppStateStatus) => void) | undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener;
    return { remove: jest.fn() };
  });
  const ids = [
    'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA',
    '11111111-1111-4111-8111-111111111111',
    'E0000000-0000-4000-8000-000000000000',
    'E0000000-0000-4000-8000-000000000001',
    '22222222-2222-4222-8222-222222222222',
    'E0000000-0000-4000-8000-000000000002',
  ];
  const fetchImplementation = jest.fn<typeof fetch>(async (input) =>
    String(input).endsWith('/events/config')
      ? response(200, { enabled: true, sample_rate: 1 })
      : response(200),
  );
  await configure({
    fetch: fetchImplementation,
    now: () => new Date(Date.now()),
    uuidFactory: () => ids.shift() ?? 'FFFFFFFF-FFFF-4FFF-8FFF-FFFFFFFFFFFF',
  });

  await track(AnalyticsEvent.AppOpen, { cold: true });
  appStateListener?.('background');
  await jest.advanceTimersByTimeAsync(ANALYTICS_SESSION_TIMEOUT_MS - 1);
  appStateListener?.('active');
  await track(AnalyticsEvent.ScreenView, { screen: AnalyticsScreen.Dashboard });

  appStateListener?.('background');
  await jest.advanceTimersByTimeAsync(ANALYTICS_SESSION_TIMEOUT_MS);
  appStateListener?.('active');
  await track(AnalyticsEvent.AppOpen, { cold: false });

  const queued: AnalyticsEventEnvelope[] = JSON.parse([...storedValues.entries()].find(([key])=> key.startsWith(ANALYTICS_QUEUE_KEY))![1]);
  expect(queued.map(({ session_id, seq }) => [session_id, seq])).toEqual([
    ['11111111-1111-4111-8111-111111111111', 0],
    ['11111111-1111-4111-8111-111111111111', 1],
    ['22222222-2222-4222-8222-222222222222', 0],
  ]);
});

test.each<[Locale, string]>([['zh', 'zh-Hans'], ['zh-Hant', 'zh-Hant'], ['en', 'en']])('analytics config and events report the interface locale without overriding platform language (%s)', async (locale, expected) => {
  setLocaleOverride(locale);
  const queue = new AnalyticsQueue();
  await queue.enqueue(event(0));
  const fetchImplementation = jest.fn<typeof fetch>()
    .mockResolvedValueOnce(response(200, { enabled: true, sample_rate: 1 }))
    .mockResolvedValueOnce(response(204));
  const flusher = makeFlusher(queue, fetchImplementation);
  await flusher.fetchConfig();
  await flusher.flush();
  expect(fetchImplementation).toHaveBeenCalledTimes(2);
  for (const [, options] of fetchImplementation.mock.calls) {
    const headers = options?.headers as Record<string, string>;
    expect(headers['X-MeetPR-Locale']).toBe(expected);
    expect(Object.keys(headers).map(key => key.toLowerCase())).not.toContain('accept-language');
  }
});

test('the sender rejects changed login, identity or build before retry, and never promotes anonymous events', async () => {
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  storedValues.set(ANALYTICS_QUEUE_KEY, JSON.stringify([event(5)]));
  const posts: {auth?:string; names:string[]; id:string; build:string; version:string}[] = [];
  const identifiers = new Set<string>();
  const signed: string[] = [];
  let owner: string | null = null;
  const options = {
    owner: () => owner,appVersion:'1.4',build:'20',
    accessTokenProvider: async () => 'secret-' + owner,
    fetch: (async (_url, init) => {
      if (init?.method !== 'POST') return response(200, { enabled:true, sample_rate:1 });
      const {events,build,app_version,anon_id} = JSON.parse(String(init.body));
      identifiers.add(anon_id);
      if (owner) signed.push((init.headers as Record<string,string>)['X-MeetPR-Event-Auth']);
      posts.push({build,version:app_version,auth: (init.headers as Record<string,string>).authorization, names:events.map((e:AnalyticsEventEnvelope)=>e.name), id:events[0].session_id});
      return response(posts.length<3 ? 503 : 204);
    }) as typeof fetch,
    sleep: async () => { owner = owner ? 'B:1' : 'A:1'; },
  };
  await configure(options);
  await track(AnalyticsEvent.AppOpen);
  await flushNow();
  await track(AnalyticsEvent.ScreenView);
  await flushNow();
  await track(AnalyticsEvent.BindWelcomeViewed);
  await flushNow();
  expect(posts.map(({auth,names})=>[auth,names])).toEqual([
    [undefined, ['app_open']], ['Bearer secret-A:1', ['screen_view']], ['Bearer secret-B:1', ['bind_welcome_viewed']],
  ]);
  expect(new Set(posts.map(p=>p.id)).size).toBe(3);
  expect(identifiers.size).toBe(3);
  expect(signed).toEqual(['required','required']);
  expect(JSON.stringify([...storedValues])).not.toContain('secret-');
  owner = 'A:2';
  await configure(options);
  await flushNow();
  expect(posts).toHaveLength(3);
  owner = 'A:1';
  await configure({...options, appVersion:'1.5',build:'21'});
  await track(AnalyticsEvent.ProgressViewed);
  await flushNow();
  await flushNow();
  expect(posts.slice(3)).toMatchObject([
    {build:'20',version:'1.4',names:['screen_view'],auth:'Bearer secret-A:1',id:posts[1].id},
    {build:'21',version:'1.5',names:['progress_viewed'],auth:'Bearer secret-A:1'},
  ]);
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, 'expired');
  await track(AnalyticsEvent.ProgressViewed);
  await flushNow();
  expect(posts).toHaveLength(5);
});

test.each([null, '2026-12-01', '2026-12-12', '2026-12-14'])(
  'missing or expired consent (%s) blocks event creation, storage and network even with a session',
  async previous => {
    if (previous) storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, previous);
    const now = jest.fn(() => new Date());
    const uuidFactory = jest.fn(() => '0defd4bb-f4b9-402c-ad85-202891451a84');
    const fetch = jest.fn<typeof globalThis.fetch>();
    await configure({ owner: () => 'session', now, uuidFactory, fetch });
    expect(operationId()).toBeUndefined();
    studentAction('timer', { stage: 'start' });
    await track(AnalyticsEvent.AppOpen);
    await flushNow();
    expect(now).not.toHaveBeenCalled();
    expect(uuidFactory).not.toHaveBeenCalled();
    expect(mockedStorage.setItem).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  },
);

test('demo mode cannot create or submit events even with an existing consent record',async()=>{
  const old = process.env.EXPO_PUBLIC_DEMO_MODE;
  const sender = jest.fn<typeof fetch>();
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY,LEGAL_VERSION);
  try {
    process.env.EXPO_PUBLIC_DEMO_MODE='1';
    const config=await configure({owner:()=> 'owner',fetch:sender});
    expect(config.enabled).toBe(false);
    await track(AnalyticsEvent.ScreenView);
    await flushNow();
    expect(sender).not.toHaveBeenCalled();
    expect([...storedValues.keys()]).toEqual([LEGAL_ACCEPTED_VERSION_KEY]);
  } finally {
    if (old==null) delete process.env.EXPO_PUBLIC_DEMO_MODE;
    else process.env.EXPO_PUBLIC_DEMO_MODE=old;
  }
});
test('a receipt after a login switch never dequeues the new account or changes the persisted event id',async()=>{
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY,LEGAL_VERSION);
  let owner='original';
  const posts:string[]=[];
  await configure({owner:()=>owner,accessTokenProvider:async()=>owner,fetch:async (_url,request)=>{
    if (!request?.body) return response(200,{enabled:true,sample_rate:1});
    const {events}=JSON.parse(String(request.body));
    posts.push(events[0].event_id);
    if (posts.length===1) owner='other';
    return response(204);
  }});
  await track(AnalyticsEvent.AppOpen); await flushNow();
  await track(AnalyticsEvent.ScreenView); await flushNow();
  owner='original'; await flushNow();
  expect(posts).toHaveLength(3);
  expect(posts[0]).not.toEqual(posts[1]);
  expect(posts[2]).toEqual(posts[0]);
});

test('scoped queue refuses new events at capacity without trimming old, deferred or unrecognized rows',async()=>{
  const origin = {appVersion:'1.0',build:'24'};
  const old = Array.from({length:1000},(_,i)=>({...event(i),origin}));
  const raw = JSON.stringify([{legacy:'unknown'},...old]);
  storedValues.set(ANALYTICS_QUEUE_KEY,raw);
  const queue = new AnalyticsQueue(AsyncStorage,origin);
  await queue.enqueue(event(1001));
  expect(await queue.count()).toBe(1000);
  expect(storedValues.get(ANALYTICS_QUEUE_KEY)).toBe(raw);
  await queue.remove(new Set([old[0].event_id,old[1].event_id]));
  await queue.enqueue(event(1002));
  expect(await queue.count()).toBe(999);
  expect(JSON.parse(storedValues.get(ANALYTICS_QUEUE_KEY)!)[0]).toEqual({legacy:'unknown'});
});
test('the scoped queue bounds payload bytes even for a single oversized event without evicting prior rows',async()=>{
  const queue = new AnalyticsQueue(AsyncStorage,{appVersion:'1.0',build:'24'});
  await queue.enqueue(event(1));
  await queue.enqueue(event(2,{props:{payload:'测'.repeat(500000)}}));
  expect(await queue.count()).toBe(1);
  expect(await queue.peek()).toEqual([event(1)]);
});

test.each([null, 'A:1'])('a sampled-out owner %s cannot suppress the first action of the next sampled-in login', async initialOwner => {
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  let owner = initialOwner;
  const ids = [
    '11111111-1111-4111-8111-111111111111', // previous installation, bucket 9523
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '22222222-2222-4222-8222-222222222222', // new installation, bucket 2225
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  ];
  const posts: { authorization: string | null; events: AnalyticsEventEnvelope[] }[] = [];
  const result = await configure({
    owner: () => owner, uuidFactory: () => ids.shift() ?? 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    accessTokenProvider: async () => 'token-' + owner,
    fetch: async (_url, init) => {
      if (init?.method !== 'POST') return response(200, { enabled:true, sample_rate:0.5 });
      posts.push({ authorization: new Headers(init.headers).get('authorization'), events: JSON.parse(String(init.body)).events });
      return response(204);
    },
  });
  expect(result.enabled).toBe(false);
  await track(AnalyticsEvent.AppOpen);
  owner = 'B:1';
  studentAction('timer',{stage:'start'});
  await flushNow();
  expect(posts).toMatchObject([{ authorization: 'Bearer token-B:1', events:[{ name:'student_action', props:{action:'timer'} }] }]);
});

test('the background confirmation flush cannot race the first signed event during activation', async () => {
  let owner: string | null = null;
  let start!: () => void;
  let release!: () => void;
  const reached = new Promise<void>(resolve => { start = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const sent: string[] = [];
  await configure({
    owner: () => owner,
    accessTokenProvider: async () => 'token-' + owner,
    fetch: async (_url, init) => {
      if (init?.method !== 'POST') {
        start();
        await blocked;
        return response(200, {enabled:true,sample_rate:1});
      }
      sent.push(new Headers(init.headers).get('authorization') ?? 'anonymous');
      return response(204);
    },
  });
  await confirmPrivacyNotice();
  await reached;
  owner = 'signed';
  const first = track(AnalyticsEvent.ScreenView);
  release();
  await first;
  await flushNow();
  expect(sent).toEqual(['Bearer token-signed']);
});

test('withdrawal clears the injected store even while initialization is waiting for the anonymous id', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  const previous = ANALYTICS_QUEUE_KEY + '[prior owner]';
  const values = new Map([[LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION], [previous, '[]'], ['training', 'keep']]);
  let release!: (value: null) => void;
  const stalled = new Promise<null>(resolve => { release = resolve; });
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  const storage = {
    async getItem(key: string) {
      if (key.startsWith('meetpr.analytics.anon_id')) { started(); return stalled; }
      return values.get(key) ?? null;
    },
    async setItem(key: string, value: string) { values.set(key, value); },
    async removeItem(key: string) { values.delete(key); },
    async getAllKeys() { return [...values.keys()]; },
    async multiRemove(keys: readonly string[]) { keys.forEach(key => values.delete(key)); },
  };
  const fetch = jest.fn<typeof globalThis.fetch>();
  const subscribe = jest.spyOn(AppState, 'addEventListener');
  const pending = configure({ storage, fetch, appVersion: '1', build: '27' });
  await reading;
  await withdrawPrivacyNotice();
  release(null);
  await pending;
  expect([...values]).toEqual([['training', 'keep']]);
  expect(subscribe).not.toHaveBeenCalled();
  expect(mockedNetInfo.addEventListener).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test('a late CN configure during withdrawal cannot reopen listeners from stale disk consent', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  storedValues.set(LEGAL_ACCEPTED_VERSION_KEY, LEGAL_VERSION);
  const subscribe = jest.spyOn(AppState, 'addEventListener');
  const fetch = jest.fn<typeof globalThis.fetch>().mockResolvedValue(response(204));
  const withdrawal = withdrawPrivacyNotice();
  const late = configure({ fetch, appVersion: '1', build: '27' });
  await Promise.all([late, withdrawal]);
  expect(subscribe).not.toHaveBeenCalled();
  expect(mockedNetInfo.addEventListener).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
