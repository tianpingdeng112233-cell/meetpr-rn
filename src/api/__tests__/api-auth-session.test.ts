import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import * as buildTrack from '@/config/build-track';
import { persistPrivacyNoticeConfirmation, withdrawPrivacyNotice } from '@/analytics';
import * as localization from 'expo-localization';
import { checkForAndroidUpdate } from '@/features/updates/android-update';
import * as SecureStore from 'expo-secure-store';
import * as coachApp from '@/config/coach-app';
import { openBrowserAsync } from 'expo-web-browser';
import { createElement, useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { z } from 'zod';

import LoginRoute from '@/app/login';
import { loginRequest, normalizeWirePhone, refreshRequest, registerRequest, UserSchema } from '../auth';
import { setLocaleOverride, type Locale } from '@/i18n';
import { ApiError, apiRequest, isAccountSuspended } from '../client';
import {
  authenticatedRequest,
  captureSessionRequest,
  getAccessToken,
  refreshAccessToken,
  resetSessionForTests,
  shouldRefreshAccessToken,
  useSessionStore,
} from '../session';

jest.mock('expo-secure-store');
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => ({ type: 'opened' })) }));
jest.mock('@/features/auth/GlobalLoginScreen', () => MockLoginScreen);

const mockLoginMount = jest.fn<() => void>();
function MockLoginScreen() {
  const [email, setEmail] = useState('');
  useEffect(() => { mockLoginMount(); }, []);
  return createElement(TextInput, { value: email, onChangeText: setEmail });
}

const secureValues = new Map<string, string>();
const mockedGetItem = jest.mocked(SecureStore.getItemAsync);
const mockedSetItem = jest.mocked(SecureStore.setItemAsync);
const mockedDeleteItem = jest.mocked(SecureStore.deleteItemAsync);

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

function requestHeaders(init?: RequestInit): Record<string, string> {
  return init?.headers as Record<string, string>;
}

function requestBody(init?: RequestInit): unknown {
  return JSON.parse(init?.body as string) as unknown;
}

const coachUser = {
  id: '00000000-0000-4000-8000-000000000000',
  phone: '+8613800138000',
  role: 'coach' as const,
  created_at: '2026-07-19T12:00:00Z',
};

const studentUser = {
  id: '10000000-0000-4000-8000-000000000000',
  phone: '+8613900139000',
  role: 'coached_student' as const,
  created_at: '2026-07-19T12:00:00.123Z',
};

function jwtWithExpiration(exp: number): string {
  const encode = (value: object) =>
    globalThis
      .btoa(JSON.stringify(value))
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  return `${encode({ alg: 'none' })}.${encode({ exp })}.signature`;
}

beforeEach(() => {
  resetSessionForTests();
  secureValues.clear();
  mockedGetItem.mockImplementation(async (key) => secureValues.get(key) ?? null);
  mockedSetItem.mockImplementation(async (key, value) => {
    secureValues.set(key, value);
  });
  mockedDeleteItem.mockImplementation(async (key) => {
    secureValues.delete(key);
  });
  globalThis.fetch = jest.fn() as unknown as typeof fetch;
});

afterEach(() => {
  jest.clearAllMocks();
  setLocaleOverride(null);
});

describe('API error classification', () => {
  test.each([
    [400, 'SETS_PLAN_DAY_NOT_PUBLISHED'],
    [409, 'SETS_ADHOC_DAY_CONFLICT'],
    [409, 'SET_NOT_STUDENT_ADDED'],
    [409, 'SET_HAS_ATTACHMENT'],
    [409, 'SET_HAS_COACH_FEEDBACK'],
    [404, 'SET_NOT_FOUND'],
  ] satisfies [number, string][])('preserves student-added HTTP %s %s as a backend ApiError', async (status, code) => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(status, { error: code }));
    const error = await apiRequest('/sets/log', { method: 'POST' }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: 'backend', status, code, envelope: { error: code } });
  });

  test('preserves CHAT_BIND_REQUIRED so student chat can show binding-invalidated copy', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(403, { error: 'CHAT_BIND_REQUIRED' }));
    await expect(apiRequest('/conversations', { method: 'POST' })).rejects.toMatchObject({
      kind: 'backend', status: 403, code: 'CHAT_BIND_REQUIRED',
    });
  });

  test('parses a known backend error envelope', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(400, {
        error: 'VALIDATION_ERROR',
        missing_fields: ['phone'],
        issues: [{ path: ['parts', 0, 'etag'], message: 'Required' }],
      }),
    );

    await expect(apiRequest('/auth/login')).rejects.toMatchObject({
      kind: 'backend',
      status: 400,
      code: 'VALIDATION_ERROR',
      envelope: {
        missing_fields: ['phone'],
        issues: [{ path: ['parts', 0, 'etag'], message: 'Required' }],
      },
    });
  });

  test.each(['BIND_REQUEST_NOT_FOUND', 'ATTACHMENT_NOT_FOUND'] as const)(
    'classifies %s as a known backend error',
    async (code) => {
      jest.mocked(fetch).mockResolvedValueOnce(mockResponse(404, { error: code }));

      await expect(apiRequest('/missing-resource')).rejects.toMatchObject({
        kind: 'backend',
        status: 404,
        code,
      });
    },
  );

  test('classifies an envelope-free 5xx response as server', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(503, '<html>down</html>'));

    await expect(apiRequest('/health')).rejects.toMatchObject({
      kind: 'server',
      status: 503,
    });
  });

  test('classifies a fetch transport failure as network', async () => {
    jest.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));

    await expect(apiRequest('/health')).rejects.toMatchObject({
      kind: 'network',
    });
  });
});

test('normalizes a phone number to the +86 wire format only when needed', () => {
  expect(normalizeWirePhone('13800138000')).toBe('+8613800138000');
  expect(normalizeWirePhone('+447700900123')).toBe('+447700900123');
});

describe('auth wire format', () => {
  test('139 advertises warmup on plans, set writes and both completions', async () => {
    for (const path of ['/plans/p', '/sets/log', '/plans/days/d/complete', '/plans/days/d/warmup/complete']) {
      jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, {}));
      await apiRequest(path, { method: path === '/plans/p' ? 'GET' : 'POST' });
      expect(requestHeaders(jest.mocked(fetch).mock.calls.at(-1)?.[1])['X-MeetPR-Caps'])
        .toBe('set-weight-nullable,tempo,warmup');
    }
  });

  test('login sends a normalized phone and JSON headers', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(200, {
        user: coachUser,
        access_token: 'access-login',
        refresh_token: 'refresh-login',
      }),
    );

    await loginRequest({ phone: '13800138000', password: 'secret' });

    const [url, init] = jest.mocked(fetch).mock.calls[0];
    expect(url).toEqual(expect.stringContaining('/auth/login'));
    expect(init?.method).toBe('POST');
    expect(requestBody(init)).toEqual({
      phone: '+8613800138000',
      password: 'secret',
    });
    expect(requestHeaders(init)).toEqual({
      accept: 'application/json',
      'X-MeetPR-Caps': 'set-weight-nullable,tempo,warmup', 'X-MeetPR-Locale': 'en',
      'content-type': 'application/json',
    });
  });

  test('register sends snake_case-compatible JSON and normalizes +86', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(200, {
        user: studentUser,
        access_token: 'access-register',
        refresh_token: 'refresh-register',
      }),
    );

    await registerRequest({
      phone: '13900139000',
      password: 'secret',
      role: 'coached_student',
    });

    const [url, init] = jest.mocked(fetch).mock.calls[0];
    expect(url).toEqual(expect.stringContaining('/auth/register'));
    expect(init?.method).toBe('POST');
    expect(requestBody(init)).toEqual({
      phone: '+8613900139000',
      password: 'secret',
      role: 'coached_student',
    });
    expect(requestHeaders(init)).toEqual({
      accept: 'application/json',
      'X-MeetPR-Caps': 'set-weight-nullable,tempo,warmup', 'X-MeetPR-Locale': 'en',
      'content-type': 'application/json',
    });
  });

  test('refresh pins the refresh_token snake_case key', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(200, {
        access_token: 'access-new',
        refresh_token: 'refresh-new',
      }),
    );

    await refreshRequest('refresh-old');

    const [url, init] = jest.mocked(fetch).mock.calls[0];
    expect(url).toEqual(expect.stringContaining('/auth/refresh'));
    expect(init?.method).toBe('POST');
    expect(requestBody(init)).toEqual({ refresh_token: 'refresh-old' });
    expect(requestHeaders(init)).toEqual({
      accept: 'application/json',
      'X-MeetPR-Caps': 'set-weight-nullable,tempo,warmup', 'X-MeetPR-Locale': 'en',
      'content-type': 'application/json',
    });
  });

  test('token-bearing JSON requests use lowercase authorization and content headers', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { ok: true }));

    await apiRequest('/protected', {
      method: 'POST',
      body: { snake_case: true },
      accessToken: 'access-token',
    });

    const [, init] = jest.mocked(fetch).mock.calls[0];
    expect(requestBody(init)).toEqual({ snake_case: true });
    expect(requestHeaders(init)).toEqual({
      accept: 'application/json',
      'X-MeetPR-Caps': 'set-weight-nullable,tempo,warmup', 'X-MeetPR-Locale': 'en',
      'content-type': 'application/json',
      authorization: 'Bearer access-token',
    });
    expect(Object.keys(requestHeaders(init))).not.toEqual(
      expect.arrayContaining(['Accept', 'Content-Type', 'Authorization']),
    );
  });
});

test.each([
  '2026-07-19T12:00:00.123Z',
  '2026-07-19T12:00:00Z',
  '2026-07-19',
])('UserSchema accepts the ISO8601 created_at variant %s', (createdAt) => {
  expect(
    UserSchema.safeParse({ ...coachUser, created_at: createdAt }).success,
  ).toBe(true);
});

test('refreshes JWT access tokens at the 60-second expiry boundary', () => {
  const nowMs = Date.UTC(2026, 6, 19, 12, 0, 0);
  const nowSeconds = Math.floor(nowMs / 1000);

  expect(shouldRefreshAccessToken(jwtWithExpiration(nowSeconds + 60), nowMs)).toBe(true);
  expect(shouldRefreshAccessToken(jwtWithExpiration(nowSeconds + 61), nowMs)).toBe(false);
  expect(shouldRefreshAccessToken(jwtWithExpiration(nowSeconds - 1), nowMs)).toBe(true);
});

test('getAccessToken pre-refreshes a JWT expiring within 60 seconds', async () => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  secureValues.set('accessToken', jwtWithExpiration(nowSeconds + 60));
  secureValues.set('refreshToken', 'refresh-old');
  jest.mocked(fetch).mockResolvedValueOnce(
    mockResponse(200, {
      access_token: 'access-refreshed',
      refresh_token: 'refresh-refreshed',
    }),
  );

  await expect(getAccessToken()).resolves.toBe('access-refreshed');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(jest.mocked(fetch).mock.calls[0][0]).toEqual(
    expect.stringContaining('/auth/refresh'),
  );
  expect(secureValues.get('refreshToken')).toBe('refresh-refreshed');
});

test('getAccessToken returns a far-future JWT without refreshing', async () => {
  const accessToken = jwtWithExpiration(Math.floor(Date.now() / 1000) + 3600);
  secureValues.set('accessToken', accessToken);
  secureValues.set('refreshToken', 'refresh-old');

  await expect(getAccessToken()).resolves.toBe(accessToken);
  expect(fetch).not.toHaveBeenCalled();
  expect(secureValues.get('refreshToken')).toBe('refresh-old');
});

test('deduplicates concurrent refresh calls into one request', async () => {
  secureValues.set('refreshToken', 'refresh-old');
  jest.mocked(fetch).mockResolvedValueOnce(
    mockResponse(200, {
      access_token: 'access-new',
      refresh_token: 'refresh-new',
    }),
  );

  const [first, second] = await Promise.all([
    refreshAccessToken(),
    refreshAccessToken(),
  ]);

  expect(first).toBe('access-new');
  expect(second).toBe('access-new');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(secureValues.get('refreshToken')).toBe('refresh-new');
});

test('recovers one 401, retries once, and persists rotated tokens', async () => {
  secureValues.set('accessToken', 'access-old');
  secureValues.set('refreshToken', 'refresh-old');
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(
      mockResponse(401, { error: 'AUTH_INVALID_CREDENTIALS' }),
    )
    .mockResolvedValueOnce(
      mockResponse(200, {
        access_token: 'access-new',
        refresh_token: 'refresh-new',
      }),
    )
    .mockResolvedValueOnce(mockResponse(200, { value: 'ok' }));

  const result = await authenticatedRequest('/protected', {
    schema: z.object({ value: z.string() }),
  });

  expect(result).toEqual({ value: 'ok' });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    expect.stringContaining('/protected'),
    expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer access-old' }),
    }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    3,
    expect.stringContaining('/protected'),
    expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer access-new' }),
    }),
  );
  expect(secureValues.get('accessToken')).toBe('access-new');
  expect(secureValues.get('refreshToken')).toBe('refresh-new');
});

test('concurrent 401 recovery reuses a token already rotated by the other request', async () => {
  secureValues.set('accessToken', 'access-old');
  secureValues.set('refreshToken', 'refresh-old');
  const secondOldTokenResponse = deferred<Response>();
  let oldTokenRequestCount = 0;
  let newTokenRequestCount = 0;

  jest.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input);
    const authorization = requestHeaders(init).authorization;

    if (url.endsWith('/auth/refresh')) {
      return mockResponse(200, {
        access_token: 'access-new',
        refresh_token: 'refresh-new',
      });
    }

    if (authorization === 'Bearer access-old') {
      oldTokenRequestCount += 1;
      return oldTokenRequestCount === 1
        ? mockResponse(401, { error: 'AUTH_INVALID_CREDENTIALS' })
        : secondOldTokenResponse.promise;
    }

    if (authorization === 'Bearer access-new') {
      newTokenRequestCount += 1;
      if (newTokenRequestCount === 1) {
        secondOldTokenResponse.resolve(
          mockResponse(401, { error: 'AUTH_INVALID_CREDENTIALS' }),
        );
      }
      return mockResponse(200, { value: `request-${newTokenRequestCount}` });
    }

    throw new Error(`Unexpected request: ${url}`);
  });

  const schema = z.object({ value: z.string() });
  const results = await Promise.all([
    authenticatedRequest('/protected', { schema }),
    authenticatedRequest('/protected', { schema }),
  ]);

  expect(results).toEqual([
    { value: 'request-1' },
    { value: 'request-2' },
  ]);
  expect(
    jest
      .mocked(fetch)
      .mock.calls.filter(([url]) => String(url).endsWith('/auth/refresh')),
  ).toHaveLength(1);
  expect(oldTokenRequestCount).toBe(2);
  expect(newTokenRequestCount).toBe(2);
  expect(secureValues.get('accessToken')).toBe('access-new');
  expect(secureValues.get('refreshToken')).toBe('refresh-new');
});

test('logs out and clears credentials when the retried request is still 401', async () => {
  secureValues.set('accessToken', 'access-old');
  secureValues.set('refreshToken', 'refresh-old');
  secureValues.set('cachedUser', JSON.stringify(coachUser));
  useSessionStore.setState({ status: 'authenticated', user: coachUser });
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(
      mockResponse(401, { error: 'AUTH_INVALID_CREDENTIALS' }),
    )
    .mockResolvedValueOnce(
      mockResponse(200, {
        access_token: 'access-new',
        refresh_token: 'refresh-new',
      }),
    )
    .mockResolvedValueOnce(
      mockResponse(401, { error: 'AUTH_INVALID_CREDENTIALS' }),
    );

  await expect(authenticatedRequest('/protected')).rejects.toMatchObject({
    kind: 'backend',
    status: 401,
  });

  expect(fetch).toHaveBeenCalledTimes(3);
  expect(useSessionStore.getState()).toMatchObject({
    status: 'anonymous',
    user: null,
  });
  expect(secureValues.size).toBe(0);
});

test.each([400, 401])(
  'logs out and clears credentials when refresh receives backend %i',
  async (status) => {
    secureValues.set('accessToken', 'not-a-jwt');
    secureValues.set('refreshToken', 'refresh-invalid');
    secureValues.set('cachedUser', JSON.stringify(coachUser));
    useSessionStore.setState({ status: 'authenticated', user: coachUser });
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(status, { error: 'AUTH_INVALID_REFRESH' }),
    );

    secureValues.delete('accessToken');
    await expect(getAccessToken()).rejects.toMatchObject({
      kind: 'backend',
      status,
    });

    expect(useSessionStore.getState()).toMatchObject({
      status: 'anonymous',
      user: null,
      authenticationError: null,
    });
    expect(secureValues.size).toBe(0);
  },
);

describe('session bootstrap failure policy', () => {
  beforeEach(() => {
    secureValues.set('accessToken', 'access-cached');
    secureValues.set('refreshToken', 'refresh-cached');
    secureValues.set('cachedUser', JSON.stringify(studentUser));
  });

  test('retains the cached authenticated session after a transport failure', async () => {
    jest.mocked(fetch).mockRejectedValueOnce(new TypeError('offline'));

    await useSessionStore.getState().bootstrap();

    expect(useSessionStore.getState()).toMatchObject({
      status: 'authenticated',
      user: studentUser,
    });
    expect(secureValues.get('refreshToken')).toBe('refresh-cached');
  });

  test.each([
    ['a 5xx response', mockResponse(503, '<html>down</html>')],
    [
      'a backend 429 response',
      mockResponse(429, { error: 'RATE_LIMITED' }),
    ],
    ['an envelope-free 403 network-kind response', mockResponse(403, '<html>forbidden</html>')],
  ])('retains the cached authenticated session after %s', async (_, response) => {
    jest.mocked(fetch).mockResolvedValueOnce(response);

    await useSessionStore.getState().bootstrap();

    expect(useSessionStore.getState()).toMatchObject({
      status: 'authenticated',
      user: studentUser,
    });
    expect(secureValues.get('accessToken')).toBe('access-cached');
    expect(secureValues.get('refreshToken')).toBe('refresh-cached');
    expect(secureValues.get('cachedUser')).toBe(JSON.stringify(studentUser));
  });

  test.each([400, 401])(
    'clears credentials and becomes anonymous after backend %i',
    async (status) => {
      jest.mocked(fetch).mockResolvedValueOnce(
        mockResponse(status, { error: 'AUTH_INVALID_REFRESH' }),
      );

      await useSessionStore.getState().bootstrap();

      expect(useSessionStore.getState()).toMatchObject({
        status: 'anonymous',
        user: null,
      });
      expect(secureValues.size).toBe(0);
    },
  );
});

describe('credential mutation races', () => {
  test('a refresh started immediately after logout cannot resurrect cleared credentials', async () => {
    secureValues.set('accessToken', 'access-old');
    secureValues.set('refreshToken', 'refresh-old');
    secureValues.set('cachedUser', JSON.stringify(coachUser));
    useSessionStore.setState({ status: 'authenticated', user: coachUser });
    const allowClearSession = deferred<void>();
    mockedDeleteItem.mockImplementation(async (key) => {
      await allowClearSession.promise;
      secureValues.delete(key);
    });

    const logoutPromise = useSessionStore.getState().logout();
    const refreshPromise = refreshAccessToken();
    allowClearSession.resolve();

    await logoutPromise;
    await expect(refreshPromise).rejects.toThrow('No refresh token is available');
    expect(mockedDeleteItem).toHaveBeenCalledTimes(4);
    expect(fetch).not.toHaveBeenCalled();
    expect(secureValues.size).toBe(0);
  });

  test('an old-generation refresh finishing during login cannot overwrite the new account', async () => {
    secureValues.set('accessToken', 'access-old');
    secureValues.set('refreshToken', 'refresh-old');
    secureValues.set('cachedUser', JSON.stringify(coachUser));
    useSessionStore.setState({ status: 'authenticated', user: coachUser });
    const oldRefreshResponse = deferred<Response>();
    const oldRefreshStarted = deferred<void>();

    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        oldRefreshStarted.resolve();
        return oldRefreshResponse.promise;
      }
      if (url.endsWith('/auth/login')) {
        return mockResponse(200, {
          user: studentUser,
          access_token: 'access-new-account',
          refresh_token: 'refresh-new-account',
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const oldRefreshPromise = refreshAccessToken();
    await oldRefreshStarted.promise;
    await useSessionStore.getState().login({
      phone: '13900139000',
      password: 'new-account-password',
    });

    oldRefreshResponse.resolve(
      mockResponse(200, {
        access_token: 'access-stale',
        refresh_token: 'refresh-stale',
      }),
    );
    await expect(oldRefreshPromise).rejects.toThrow(
      'The session changed while the request was in flight',
    );

    expect(useSessionStore.getState()).toMatchObject({
      status: 'authenticated',
      user: studentUser,
    });
    expect(secureValues.get('accessToken')).toBe('access-new-account');
    expect(secureValues.get('refreshToken')).toBe('refresh-new-account');
    expect(JSON.parse(secureValues.get('cachedUser') ?? 'null')).toEqual(studentUser);
  });
});

test('ApiError remains identifiable across callers', () => {
  expect(new ApiError('network', 'offline')).toBeInstanceOf(ApiError);
});

test.each<[Locale, string]>([['zh', 'zh-Hans'], ['zh-Hant', 'zh-Hant'], ['en', 'en']])('every API request reports a single interface language (%s)', async (locale, expected) => {
  setLocaleOverride(locale);
  jest.mocked(fetch).mockResolvedValue(mockResponse(200, {}));
  await apiRequest('/auth/signup-code', { method: 'POST', body: { email: 'locale@example.test' } });
  await apiRequest('/me', { accessToken: 'test-token' });
  for (const [, options] of jest.mocked(fetch).mock.calls) {
    expect(requestHeaders(options)['X-MeetPR-Locale']).toBe(expected);
    expect(Object.keys(requestHeaders(options)).map(key => key.toLowerCase())).not.toContain('accept-language');
  }
});

describe('student-only app', () => {
  test.each([
    ['email', 'coach'], ['Google', 'coach'], ['email', 'future_role'],
  ])('%s sign-in blocks %s before saving tokens', async (method, role) => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, {
      user: { ...coachUser, role }, access_token: 'issued-access', refresh_token: 'issued-refresh',
    }));
    const session = useSessionStore.getState();
    const attempt = method === 'Google'
      ? session.loginWithGoogle({ idToken: 'google-test' })
      : session.loginWithEmail({ email: 'coach@example.test', password: 'test-only' });
    await expect(attempt).rejects.toMatchObject({ name: 'CoachAppBlockedError' });

    expect(useSessionStore.getState()).toMatchObject({
      status: 'anonymous', user: null, authenticationError: { name: 'CoachAppBlockedError' },
    });
    expect(mockedSetItem).not.toHaveBeenCalled();
    expect(secureValues.size).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['email login', 'coached_student'], ['Google login', 'self_train_student'], ['email registration', 'coached_student'],
  ])('%s admits a %s and restores the session on restart', async (method, role) => {
    const user = { ...studentUser, role };
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, {
      user, access_token: 'student-access', refresh_token: 'student-refresh',
    })).mockResolvedValue(mockResponse(200, { access_token: 'renewed-access', refresh_token: 'renewed-refresh' }));
    const credentials = { email: 'student@example.test', password: 'test-only' };
    const session = useSessionStore.getState();
    if (method === 'Google login') await session.loginWithGoogle({ idToken: 'google-test' });
    else if (method === 'email registration') await session.registerWithEmail(credentials);
    else await session.loginWithEmail(credentials);
    expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', user, authenticationError: null });
    expect(secureValues.get('refreshToken')).toBe('student-refresh');
    resetSessionForTests();
    await useSessionStore.getState().bootstrap();
    expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', user, authenticationError: null });
    expect(secureValues.get('refreshToken')).toBe('renewed-refresh');
  });

  test('reopening the coach app admits and persists a coach login', async () => {
    const flag = jest.replaceProperty(coachApp, 'COACH_APP_ENABLED', true);
    try {
      jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, {
        user: coachUser, access_token: 'coach-access', refresh_token: 'coach-refresh',
      }));
      await useSessionStore.getState().loginWithEmail({ email: 'coach@example.test', password: 'test-only' });
      expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', user: coachUser });
      expect(secureValues.get('refreshToken')).toBe('coach-refresh');
    } finally { flag.restore(); }
  });

  test('a late blocked login preserves the newer student session', async () => {
    const started = deferred<void>();
    const coachResponse = deferred<Response>();
    jest.mocked(fetch)
      .mockImplementationOnce(() => { started.resolve(); return coachResponse.promise; })
      .mockResolvedValueOnce(mockResponse(200, {
        user: studentUser, access_token: 'student-access', refresh_token: 'student-refresh',
      }));
    const coachAttempt = useSessionStore.getState().loginWithEmail({
      email: 'coach@example.test', password: 'test-only',
    });
    await started.promise;
    await useSessionStore.getState().login({ phone: '13900139000', password: 'test-only' });
    coachResponse.resolve(mockResponse(200, {
      user: coachUser, access_token: 'late-access', refresh_token: 'late-refresh',
    }));
    await expect(coachAttempt).rejects.toMatchObject({ name: 'CoachAppBlockedError' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(secureValues.get('accessToken')).toBe('student-access');
    expect(secureValues.get('refreshToken')).toBe('student-refresh');
    expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', user: studentUser, authenticationError: null });
  });

  test.each(['coach', 'future_role'])('cold start clears cached %s before refresh and forgets the reason on restart', async role => {
    secureValues.set('accessToken', 'cached-access');
    secureValues.set('refreshToken', 'cached-refresh');
    secureValues.set('cachedUser', JSON.stringify({ ...coachUser, role }));
    const states: string[] = [];
    const stop = useSessionStore.subscribe(state => states.push(state.status));
    try { await useSessionStore.getState().bootstrap(); } finally { stop(); }
    expect(states).not.toContain('authenticated');
    expect(useSessionStore.getState()).toMatchObject({
      status: 'anonymous', user: null, bootstrapped: true, authenticationError: { name: 'CoachAppBlockedError' },
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(mockedSetItem).not.toHaveBeenCalled();
    expect(secureValues.size).toBe(0);
    resetSessionForTests();
    await useSessionStore.getState().bootstrap();
    expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', authenticationError: null });
  });
});

test('multipart requests preserve the native form, authentication and the generated boundary', async () => {
  const body = new FormData();
  body.append('message', 'Hello');
  jest.mocked(fetch).mockResolvedValueOnce(mockResponse(201, { ok: true }));
  await apiRequest('/student/feedback', { method: 'POST', body, accessToken: 'test-token' });
  const [, init] = jest.mocked(fetch).mock.calls[0];
  expect(init?.body).toBe(body);
  expect(requestHeaders(init).authorization).toBe('Bearer test-token');
  expect(requestHeaders(init)['content-type']).toBeUndefined();
});

function renderedText(node: ReactTestInstance | string): string {
  return typeof node === 'string' ? node : node.children.map(renderedText).join('');
}

test('the login screen stays mounted with its entered email when the suspension dialog opens and closes', () => {
  let screen!: ReactTestRenderer;
  act(() => { screen = create(createElement(LoginRoute)); });
  try {
    const email = () => screen.root.findByType(TextInput);
    act(() => email().props.onChangeText('student@example.test'));
    expect(screen.root.findAllByType(Modal)).toHaveLength(0);
    const error = new ApiError('backend', 'suspended', { status: 403, code: 'ACCOUNT_SUSPENDED' });
    act(() => useSessionStore.setState({ authenticationError: error }));
    const dialog = screen.root.findByType(Modal);
    expect(mockLoginMount).toHaveBeenCalledTimes(1);
    expect(email().props.value).toBe('student@example.test');
    act(() => dialog.props.onRequestClose());
    expect(screen.root.findAllByType(Modal)).toHaveLength(0);
    expect(mockLoginMount).toHaveBeenCalledTimes(1);
    expect(email().props.value).toBe('student@example.test');
  } finally {
    act(() => screen.unmount());
  }
});

test.each<['login' | 'access' | 'refresh', Locale, string, string, string]>([
  ['login', 'en', 'If you have questions, leave us a message at meetpr.cn/support/', 'Leave a message', 'Got it'],
  ['access', 'zh', '如有疑问，请到 meetpr.cn/support/ 留言', '去留言', '知道了'],
  ['refresh', 'zh-Hant', '如有疑問，請到 meetpr.cn/support/ 留言', '去留言', '知道了'],
])('suspension at %s returns to login with the support dialog', async (path, locale, message, leave, ok) => {
  setLocaleOverride(locale);
  secureValues.set('accessToken', 'active-token');
  secureValues.set('refreshToken', 'refresh-token');
  useSessionStore.setState({ status: 'authenticated', user: studentUser });
  if (path === 'refresh') jest.mocked(fetch).mockResolvedValueOnce(mockResponse(401, { error: 'AUTH_INVALID_TOKEN' }));
  const body = path === 'refresh'
    ? { error: 'AUTH_INVALID_REFRESH', reason: 'ACCOUNT_SUSPENDED' }
    : { error: 'ACCOUNT_SUSPENDED' };
  jest.mocked(fetch).mockResolvedValueOnce(mockResponse(path === 'login' ? 403 : 401, body));
  const request = path === 'login' ? useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'test' }) : authenticatedRequest('/me');
  await expect(request).rejects.toMatchObject({ code: body.error });
  expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', user: null });
  expect(isAccountSuspended(useSessionStore.getState().authenticationError)).toBe(true);
  expect(secureValues.size).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(path === 'refresh' ? 2 : 1);
  let screen!: ReactTestRenderer;
  act(() => { screen = create(createElement(LoginRoute)); });
  try {
    const dialog = screen.root.findByType(Modal);
    const bodyText = dialog.findAllByType(Text).find(node => renderedText(node) === message);
    expect(bodyText).toBeDefined();
    expect(renderedText(dialog)).not.toContain('@');
    const link = bodyText!.findByProps({ accessibilityRole: 'link' });
    expect(renderedText(link)).toBe('meetpr.cn/support/');
    expect(StyleSheet.flatten(link.props.style)).toMatchObject({ textDecorationLine: 'underline' });
    expect(link.props.onPress).toEqual(expect.any(Function));
    const button = (label: string) => dialog.findAllByProps({ accessibilityRole: 'button', accessibilityLabel: label })[0];
    expect(button(leave)).toBeDefined();
    expect(button(ok)).toBeDefined();
    const action = { login: button(leave), access: link, refresh: button(ok) }[path];
    act(() => action.props.onPress());
    if (path === 'refresh') expect(openBrowserAsync).not.toHaveBeenCalled();
    else expect(openBrowserAsync).toHaveBeenCalledWith('https://meetpr.cn/support/');
    expect(screen.root.findAllByType(Modal)).toHaveLength(0);
  } finally {
    act(() => screen.unmount());
  }
});

test('a suspension during a token-bound video transfer ends only the captured session', async () => {
  secureValues.set('accessToken', 'video-token');
  useSessionStore.setState({ status: 'authenticated', user: studentUser });
  const request = await captureSessionRequest();
  jest.mocked(fetch).mockResolvedValue(mockResponse(401, { error: 'ACCOUNT_SUSPENDED' }));
  await expect(request('/uploads/initiate')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
  expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', authenticationError: { code: 'ACCOUNT_SUSPENDED' } });
  useSessionStore.setState({ status: 'authenticated', user: coachUser, authenticationError: null });
  await expect(request('/uploads/old/abort')).rejects.toMatchObject({ code: 'ACCOUNT_SUSPENDED' });
  expect(useSessionStore.getState().user).toEqual(coachUser);
});

test('CN withdrawal aborts live upload requests and permits no fetch from late cleanup or retries', async () => {
  const track = jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  try {
    secureValues.set('accessToken', 'video-token');
    useSessionStore.setState({ status: 'authenticated', user: studentUser });
    const cleanup = await captureSessionRequest();
    const pending = deferred<Response>();
    jest.mocked(fetch).mockReturnValue(pending.promise);
    const upload = authenticatedRequest('/uploads/initiate', { method: 'POST', signal: new AbortController().signal });
    const chat = cleanup('/uploads/chat/complete');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fetch).toHaveBeenCalledTimes(2);
    const signals = jest.mocked(fetch).mock.calls.map(([, init]) => init?.signal);
    await withdrawPrivacyNotice();
    await useSessionStore.getState().logout();
    jest.mocked(fetch).mockClear();
    pending.resolve(mockResponse(200, {}));
    await Promise.allSettled([upload, chat]);
    const locale = jest.spyOn(localization, 'getLocales').mockClear();
    await checkForAndroidUpdate({ platform: 'android', track: 'china', applicationId: 'com.meetpr.app', buildVersion: '27' });
    await Promise.allSettled([cleanup('/uploads/chat/abort'), cleanup('/uploads/chat', { method: 'DELETE' }), apiRequest('/uploads/retry')]);
    expect(fetch).toHaveBeenCalledTimes(0);
    expect(locale).not.toHaveBeenCalled();
    expect(signals.map(signal => signal?.aborted)).toEqual([true, true]);
    await persistPrivacyNoticeConfirmation();
    await expect(cleanup('/uploads/chat/abort')).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(0);
    await apiRequest('/auth/login');
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally { track.restore(); jest.restoreAllMocks(); }
});

test('130 requests reference sets on plan routes only', async () => {
  jest.mocked(fetch).mockResolvedValue(mockResponse(200, {}));
  for (const path of ['/plans/id', '/students/id/plans?include_all=true', '/students/id/plan-handoff', '/me']) {
    await apiRequest(path);
    expect(requestHeaders(jest.mocked(fetch).mock.calls.at(-1)![1])['X-MeetPR-Targets']).toBe(path === '/me' ? undefined : '3');
  }
});
