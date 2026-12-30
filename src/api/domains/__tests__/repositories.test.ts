import * as SecureStore from 'expo-secure-store';
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

import { plan } from '@/domain/plan/test-fixtures';
import { plansRepository } from '../plans';
import { onboardingRepository } from '../onboarding';
import { setsRepository } from '../sets';
import { resetSessionForTests } from '../../session';

jest.mock('expo-secure-store');

const STUDENT_ID = '10000000-0000-4000-8000-000000000000';
const PLAN_EXERCISE_ID = '50000000-0000-4000-8000-000000000000';
const SET_ID = '70000000-0000-4000-8000-000000000000';
const BATCH_ID = '80000000-0000-4000-8000-000000000000';
const NOW = '2026-07-19T12:00:00Z';

function mockResponse(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as unknown as Response;
}

function requestHeaders(init?: RequestInit): Record<string, string> {
  return init?.headers as Record<string, string>;
}

function requestBody(init?: RequestInit): unknown {
  return JSON.parse(init?.body as string) as unknown;
}

beforeEach(() => {
  resetSessionForTests();
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async (key) =>
    key === 'accessToken' ? 'access-token' : null,
  );
  globalThis.fetch = jest.fn() as unknown as typeof fetch;
});

afterEach(() => {
  jest.clearAllMocks();
});

describe('domain repositories through authenticatedRequest', () => {
  test('139 posts only warmup completion and preserves the frozen receipt and unavailable code', async () => {
    const receipt = { warmup: { keys: ['a'], done_at: NOW }, warmup_contents: { a: { name: 'A', items: [] } } };
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, receipt))
      .mockResolvedValueOnce(mockResponse(409, { error: 'WARMUP_NOT_AVAILABLE' }));
    await expect(plansRepository.completeWarmup(SET_ID)).resolves.toEqual(receipt);
    const [url, init] = jest.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain(`/plans/days/${SET_ID}/warmup/complete`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeUndefined();
    await expect(plansRepository.completeWarmup(SET_ID)).rejects.toMatchObject({ status: 409, code: 'WARMUP_NOT_AVAILABLE' });
  });

  test.each<[number, string]>([[403, 'NOT_PLAN_STUDENT'], [409, 'PLAN_NOT_ACTIVE'], [409, 'PLAN_DAY_REST']])(
    '139 warmup completion preserves HTTP %i %s', async (status, code) => {
      jest.mocked(fetch).mockResolvedValueOnce(mockResponse(status, { error: code }));
      await expect(plansRepository.completeWarmup(SET_ID)).rejects.toMatchObject({ status, code });
    });

  test('completes a day and undoes through the completion endpoint', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { id: BATCH_ID, plan_day_id: SET_ID, student_id: STUDENT_ID, source: 'manual', completed_at: NOW }));
    await expect(plansRepository.completeDay(SET_ID)).resolves.toMatchObject({ plan_day_id: SET_ID, completed_at: NOW });
    const [url, init] = jest.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain(`/plans/days/${SET_ID}/complete`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeUndefined();
    expect(requestHeaders(init).authorization).toBe('Bearer access-token');
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(204));
    await expect(plansRepository.undoDayCompletion(SET_ID)).resolves.toBeUndefined();
    expect(jest.mocked(fetch).mock.calls[1][1]?.method).toBe('DELETE');
  });

  test('undo converges silently when there is no completion to undo', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(409, { error: 'NO_COMPLETION_TO_UNDO' }));
    await expect(plansRepository.undoDayCompletion(SET_ID)).resolves.toBeUndefined();
  });

  test.each(['UNDO_WINDOW_PASSED', 'NOT_LATEST_COMPLETION'] as const)('undo preserves %s for localized feedback', async code => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(409, { error: code }));
    await expect(plansRepository.undoDayCompletion(SET_ID)).rejects.toMatchObject({ code, status: 409 });
  });

  test('POSTs strict snake_case set-log body and parses its two-field response', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(201, { id: SET_ID, logged_at: NOW }),
    );

    await expect(
      setsRepository.upsert({
        plan_exercise_id: PLAN_EXERCISE_ID,
        logged_date: '2026-07-19',
        set_index: 0,
        weight_kg: '120.00',
        reps: 5,
        rpe: '8.5',
        completed: true,
      }),
    ).resolves.toEqual({ id: SET_ID, logged_at: NOW });

    const [url, init] = jest.mocked(fetch).mock.calls[0];
    expect(String(url)).toContain('/sets/log');
    expect(init?.method).toBe('POST');
    expect(requestBody(init)).toEqual({
      plan_exercise_id: PLAN_EXERCISE_ID,
      logged_date: '2026-07-19',
      set_index: 0,
      weight_kg: '120.00',
      reps: 5,
      rpe: '8.5',
      completed: true,
      failed: false,
    });
  });

  test('GETs the dashboard e1RM range without overriding the plan scope default', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { logs: [] }));

    await expect(
      setsRepository.range(STUDENT_ID, {
        from: '1970-01-01',
        to: '2026-07-19',
      }),
    ).resolves.toEqual({ logs: [] });

    const [url] = jest.mocked(fetch).mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.searchParams.get('from')).toBe('1970-01-01');
    expect(parsed.searchParams.get('to')).toBe('2026-07-19');
    expect(parsed.searchParams.has('scope')).toBe(false);
  });

  test('refetched backfills retain their actual date at local noon while live timestamps remain exact', async () => {
    const serverTime = new Date(2026, 8, 21, 10, 30).toISOString();
    const base = { id: SET_ID, student_id: STUDENT_ID, plan_exercise_id: PLAN_EXERCISE_ID, exercise_id: PLAN_EXERCISE_ID, set_index: 0, weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, adhoc: false, logged_at: serverTime };
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { logs: [{ ...base, logged_date: '2026-09-19' }, { ...base, logged_date: '2026-09-21' }] }));
    const result = await setsRepository.range(STUDENT_ID, { from: '2026-09-01', to: '2026-09-22' });
    expect(result.logs.map(log => log.logged_at)).toEqual([new Date(2026, 8, 19, 12).toISOString(), serverTime]);
    expect(result.logs.map(log => log.syntheticLoggedAt)).toEqual([true, undefined]);
  });

  test('maps onboarding 404 to the null query empty state', async () => {
    jest.mocked(fetch).mockResolvedValueOnce(
      mockResponse(404, { error: 'ONBOARDING_NOT_FOUND' }),
    );

    await expect(onboardingRepository.get(STUDENT_ID)).resolves.toBeNull();
  });
});

test('plan details accept an absent or open date window and ignore legacy options', async () => {
  const fixture = plan([], { id: BATCH_ID, trainee_id: STUDENT_ID });
  const date_window = { from: '2026-12-21', to: null };
  jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { ...fixture, week_date_options: [] }))
    .mockResolvedValueOnce(mockResponse(200, { ...fixture, date_window }));
  await expect(plansRepository.detail(BATCH_ID)).resolves.toEqual(fixture);
  await expect(plansRepository.detail(BATCH_ID)).resolves.toEqual({ ...fixture, date_window });
});

test('training dates PUT sends only changed day wire fields and reads the whole plan', async () => {
  const result = { date_window: { from: '2026-12-21', to: '2027-01-05' },
    days: [{ day_id: SET_ID, date: '2026-12-24', coach_date: '2026-12-23' },
      { day_id: PLAN_EXERCISE_ID, date: '2026-12-30', coach_date: null }] };
  jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { ...result, week_date_options: [] }));
  const change = { day_id: SET_ID, from_date: '2026-12-23', to_date: '2026-12-24' };
  await expect(plansRepository.updateTrainingDates(BATCH_ID, [{ ...change, week: 4, ordinal: 2, coach_date: change.from_date }])).resolves.toEqual(result);
  const [url, init] = jest.mocked(fetch).mock.calls[0];
  expect(String(url)).toContain(`/plans/${BATCH_ID}/training-dates`);
  expect(init?.method).toBe('PUT');
  expect(requestBody(init)).toEqual({ days: [change] });
});

test('intro receipt is read across devices and acknowledged with an empty PUT', async () => {
  jest.mocked(fetch).mockResolvedValueOnce(mockResponse(200, { seen: ['student_update_12'] }))
    .mockResolvedValueOnce(mockResponse(204));
  await expect(plansRepository.seenIntros()).resolves.toEqual({ seen: ['student_update_12'] });
  await plansRepository.acknowledgeUpdate(12);
  expect(String(jest.mocked(fetch).mock.calls[0][0])).toMatch(/\/me\/intros$/);
  const [url, init] = jest.mocked(fetch).mock.calls[1];
  expect(String(url)).toMatch(/\/me\/intros\/student_update_12$/);
  expect(init?.method).toBe('PUT');
  expect(init?.body).toBeUndefined();
});

test('147 request sends only the trimmed reason and client_id; 201, 200, 204 and error envelopes', async () => {
  const skip = { id: BATCH_ID, status: 'pending', reason: 'Away', requested_at: NOW, decided_at: null };
  jest
    .mocked(fetch)
    .mockResolvedValueOnce(mockResponse(201, { skip }))
    .mockResolvedValueOnce(mockResponse(200, { skip }))
    .mockResolvedValueOnce(mockResponse(204));
  for (let i = 0; i < 2; i++) {
    await expect(plansRepository.requestDaySkip(SET_ID, BATCH_ID, ' Away ')).resolves.toEqual({ skip });
    const [url, init] = jest.mocked(fetch).mock.calls[i];
    expect(String(url)).toContain('/plans/days/' + SET_ID + '/skip-request');
    expect(init?.method).toBe('POST');
    expect(requestBody(init)).toEqual({ client_id: BATCH_ID, reason: 'Away' });
  }
  await plansRepository.removeDaySkip(SET_ID);
  const [url, init] = jest.mocked(fetch).mock.calls[2];
  expect(String(url)).toContain('/plans/days/' + SET_ID + '/skip-request');
  expect(init?.method).toBe('DELETE');
  expect(init?.body).toBeUndefined();
  for (const [status, code] of [
    [403, 'CHAT_BIND_REQUIRED'],
    [403, 'NOT_PLAN_STUDENT'],
    [409, 'DAY_ALREADY_SKIPPED'],
    [422, 'CONTENT_BLOCKED'],
  ]) {
    jest.mocked(fetch).mockResolvedValueOnce(mockResponse(Number(status), { error: code }));
    await expect(plansRepository.requestDaySkip(SET_ID, BATCH_ID, 'Away')).rejects.toMatchObject({ status, code });
  }
});
