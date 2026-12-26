import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient } from '@tanstack/react-query';
import { useSessionStore } from '@/api/session';
import { ApiError } from '@/api/client';
import { plansRepository, planKeys, type PlanDetail } from '@/api/domains/plans';
import { day, plan } from '@/domain/plan/test-fixtures';
import { WarmupOutbox } from '../warmup-outbox';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
const login = (id: string) => useSessionStore.setState({
  user: { id, phone: '', role: 'coached_student', created_at: '2026-12-26T00:00:00Z' },
});
const today = day('old', { warmup: { keys: ['a'], done_at: null } });
const contents = { a: { name: '通用', items: [{ kind: 'exercise' as const, exercise_id: 'x', name: '呼吸' }] } };
const response = { warmup: { keys: ['a'], done_at: '2026-12-26T00:00:00Z' }, warmup_contents: contents };
const queue = () => new WarmupOutbox('student', client);

beforeEach(() => {
  login('student');
  client.setQueryData(planKeys.detail('plan'), plan([today], { warmup_contents: contents }));
});
afterEach(async () => {
  useSessionStore.setState({ user: null });
  jest.restoreAllMocks();
  client.clear();
  await AsyncStorage.clear();
});

test('139 offline completion survives restart, concurrent retries deliver once and keep the frozen receipt', async () => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(response);
  const first = queue();
  await first.enqueue(today);
  await first.enqueue(today);
  expect(send).not.toHaveBeenCalled();
  await first.flush();
  expect(send).toHaveBeenCalledTimes(1);
  const restarted = queue();
  await restarted.restore();
  expect(restarted.isDone('old')).toBe(true);
  await Promise.all([restarted.flush(), restarted.flush()]);
  expect(send).toHaveBeenCalledTimes(2);
  const cached = client.getQueryData<PlanDetail>(planKeys.detail('plan'))!;
  expect(cached.days[0]).toMatchObject({ warmup: response.warmup, completed_at: null });
  expect(cached.warmup_contents).toEqual(contents);
  await queue().flush();
  expect(send).toHaveBeenCalledTimes(2);
});

test('139 logout and account switches cannot send another student’s pending entry', async () => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockResolvedValue(response);
  const first = queue();
  await first.enqueue(today);
  useSessionStore.setState({ user: null });
  await first.flush();
  login('other');
  const other = new WarmupOutbox('other', client);
  await other.flush();
  expect(other.isDone('old')).toBe(false);
  await first.flush();
  expect(send).not.toHaveBeenCalled();
  login('student');
  await queue().flush();
  expect(send).toHaveBeenCalledTimes(1);
});

test.each([401, 429, 500, 503])('139 retains HTTP %i for retry', async status => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValueOnce(new ApiError('server', 'retry', { status }))
    .mockResolvedValue(response);
  const first = queue();
  await first.enqueue(today);
  await first.flush();
  await queue().flush();
  expect(send).toHaveBeenCalledTimes(2);
});

test('139 other 403 errors keep the original day for retry without looking up a replacement', async () => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValueOnce(
    new ApiError('backend', 'forbidden', { status: 403, code: 'AUTHORIZATION_FORBIDDEN' })).mockResolvedValue(response);
  const lookup = jest.spyOn(plansRepository, 'detail').mockResolvedValue(plan([]));
  const first = queue();
  await first.enqueue(today);
  await first.flush();
  expect(first.isDone('old')).toBe(true);
  await queue().flush();
  expect(send.mock.calls.map(([id]) => id)).toEqual(['old', 'old']);
  expect(lookup).not.toHaveBeenCalled();
});

const missing = new ApiError('backend', 'missing', { status: 404 });
const staleDay = new ApiError('backend', 'NOT_PLAN_STUDENT', { status: 403, code: 'NOT_PLAN_STUDENT' });
const rebuilt = { ...today, id: 'new' };

test.each([staleDay, missing])('139 HTTP $status remaps once to an unfinished warmup in the same plan, week and weekday', async error => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValueOnce(error).mockResolvedValue(response);
  const fresh = plan([{ ...rebuilt, id: 'later', week_number: 2 }, rebuilt], { warmup_contents: contents });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(fresh);
  const first = queue();
  await first.enqueue(today);
  await Promise.all([first.flush(), first.flush()]);
  expect(send.mock.calls.map(([id]) => id)).toEqual(['old', 'new']);
  expect(first.isDone('old')).toBe(false);
  expect(first.isDone('new')).toBe(true);
  await queue().flush();
  expect(send).toHaveBeenCalledTimes(2);
});

test('139 a 403 NOT_PLAN_STUDENT drops the old day when no replacement matches', async () => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValue(staleDay);
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(plan([{ ...rebuilt, week_number: 2 }], { warmup_contents: contents }));
  const first = queue();
  await first.enqueue(today);
  await first.flush();
  expect(first.isDone('old')).toBe(false);
  await queue().flush();
  expect(send.mock.calls.map(([id]) => id)).toEqual(['old']);
});

test.each([403, 404])('139 plan detail HTTP %i drops a stale day without retry', async status => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValue(staleDay);
  const lookup = jest.spyOn(plansRepository, 'detail').mockRejectedValue(new ApiError('backend', 'inaccessible', { status }));
  const first = queue();
  await first.enqueue(today);
  await first.flush();
  expect(first.isDone('old')).toBe(false);
  expect(client.getQueryState(planKeys.detail('plan'))?.isInvalidated).toBe(true);
  await queue().flush();
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledTimes(1);
});

test.each<[string, PlanDetail]>([
  ['different plan', plan([rebuilt], { id: 'different', warmup_contents: contents })],
  ['different weekday', plan([{ ...rebuilt, day_of_week: 3 }], { warmup_contents: contents })],
  ['different week', plan([{ ...rebuilt, week_number: 4 }], { warmup_contents: contents })],
  ['already done', plan([{ ...rebuilt, warmup: response.warmup }], { warmup_contents: contents })],
  ['missing content', plan([rebuilt])],
  ['no warmup', plan([day('new')])],
  ['unchanged id', plan([today], { warmup_contents: contents })],
])('139 drops 404 for %s', async (_, detail) => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValue(missing);
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(detail);
  const first = queue();
  await first.enqueue(today);
  await first.flush();
  await queue().flush();
  expect(first.isDone('old')).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
});

test('139 a failed 404 lookup retries, switching accounts during lookup never redirects the write', async () => {
  const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValue(missing);
  jest.spyOn(plansRepository, 'detail').mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async () => {
    login('other');
    return plan([rebuilt], { warmup_contents: contents });
  });
  const first = queue();
  await first.enqueue(today);
  await first.flush();
  await first.flush();
  expect(send.mock.calls.map(([id]) => id)).toEqual(['old', 'old']);
});

test.each(['WARMUP_NOT_AVAILABLE', 'PLAN_NOT_ACTIVE', 'PLAN_DAY_REST'] as const)(
  '139 a 409 %s removes the pending mark and invalidates the stale plan', async code => {
    const send = jest.spyOn(plansRepository, 'completeWarmup').mockRejectedValue(
      new ApiError('backend', 'gone', { status: 409, code }));
    const first = queue();
    await first.enqueue(today);
    await first.flush();
    expect(first.isDone('old')).toBe(false);
    expect(client.getQueryState(planKeys.detail('plan'))?.isInvalidated).toBe(true);
    await queue().flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

test('139 a late response from a previous mount cannot erase a second offline completion', async () => {
  let resolve!: (value: typeof response) => void;
  jest.spyOn(plansRepository, 'completeWarmup').mockImplementationOnce(() =>
    new Promise(done => { resolve = done; }));
  const first = queue();
  await first.enqueue(today);
  const sending = first.flush();
  const second = queue();
  await second.enqueue(day('other'));
  resolve(response);
  await sending;
  const cold = queue();
  await cold.restore();
  expect(cold.isDone('other')).toBe(true);
  expect(cold.isDone('old')).toBe(false);
});

test('139 unreadable warmup storage cannot poison the workout or overwrite unparsed data', async () => {
  const outbox = queue();
  const key = 'training.pre-warmup.v1.student';
  await AsyncStorage.setItem(key, '{"pending":null}');
  await expect(outbox.flush()).rejects.toThrow();
  expect(outbox.isDone('old')).toBe(false);
  expect(await AsyncStorage.getItem(key)).toBe('{"pending":null}');
  await AsyncStorage.setItem(key, JSON.stringify([today]));
  await outbox.restore();
  expect(outbox.isDone('old')).toBe(true);
});

test.each(['post', 'lookup'])('139 a stalled %s cannot block future foreground retries', async phase => {
  jest.useFakeTimers();
  try {
    const send = jest.spyOn(plansRepository, 'completeWarmup').mockResolvedValue(response);
    if (phase === 'post') send.mockImplementationOnce(() => new Promise(() => {}));
    else {
      send.mockRejectedValueOnce(missing);
      jest.spyOn(plansRepository, 'detail').mockImplementationOnce(() => new Promise(() => {}));
    }
    const first = queue();
    await first.enqueue(today);
    void first.flush();
    await jest.advanceTimersByTimeAsync(31_000);
    void first.flush();
    await jest.advanceTimersByTimeAsync(10);
    expect(send).toHaveBeenCalledTimes(2);
    expect(client.getQueryData<PlanDetail>(planKeys.detail('plan'))?.days[0].warmup).toEqual(response.warmup);
  } finally { jest.useRealTimers(); }
});
