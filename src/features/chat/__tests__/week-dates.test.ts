import { ApiError } from '@/api/client';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient } from '@tanstack/react-query';
import { chatRepository, type Conversation } from '@/api/domains/chat';
import { planKeys, plansRepository } from '@/api/domains/plans';
import { useSessionStore } from '@/api/session';
import { day, plan } from '@/domain/plan/test-fixtures';
import { setLocaleOverride } from '@/i18n';
import { WeekDateSession, nextTrainingIntro } from '@/features/training/week-dates';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));

const original = plan([day('d2', { shifted_to_date: '2026-12-23', week_number: 4 })], { coach_id: 'coach' });
const move = { week: 4, day_id: 'd2', ordinal: 2, from_date: '2026-12-23', to_date: '2026-12-24', coach_date: '2026-12-23' };
const result = { date_window: { from: '2026-12-21', to: null }, days: [{ day_id: 'd2', date: '2026-12-24', coach_date: '2026-12-23' }] };
const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
const key = planKeys.detail(original.id);
beforeEach(() => {
  setLocaleOverride('zh');
  useSessionStore.setState({ user: { id: 'student', role: 'coached_student', phone: null, created_at: '' } });
  client.setQueryData(key, original);
  jest.spyOn(plansRepository, 'updateTrainingDates').mockResolvedValue(result);
  jest.spyOn(chatRepository, 'open').mockResolvedValue({ conversation: { id: 'chat', other_party: { display_name: '陈教练' } } as Conversation });
  jest.spyOn(chatRepository, 'send').mockResolvedValue({ message: { id: 'sent' } } as Awaited<ReturnType<typeof chatRepository.send>>);
});
afterEach(async () => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  useSessionStore.setState({ user: null });
  setLocaleOverride(null);
  client.clear();
  await AsyncStorage.clear();
});

test('release previews immediately, saves once before telling the coach and updates the shared plan', async () => {
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  expect(session.preview(original)?.days[0].shifted_to_date).toBe('2026-12-24');
  expect(chatRepository.send).not.toHaveBeenCalled();
  await Promise.all([session.flush(), session.flush()]);
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
  expect(chatRepository.send).toHaveBeenCalledTimes(1);
  expect(chatRepository.send).toHaveBeenCalledWith('chat', '我调整了 W4 的训练日期\nD2 周三 12/23 → 周四 12/24', expect.any(String));
  expect(client.getQueryData(key)).toMatchObject({ date_window: result.date_window, days: [{ shifted_to_date: '2026-12-24', coach_date: '2026-12-23' }] });
});

test('a second move resets five seconds, holding pauses and the message compares with the first date', async () => {
  jest.useFakeTimers();
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  await jest.advanceTimersByTimeAsync(4500);
  session.hold(true);
  await jest.advanceTimersByTimeAsync(5000);
  session.hold(false);
  await session.change(original, [{ ...move, from_date: move.to_date, to_date: '2026-12-26' }]);
  await jest.advanceTimersByTimeAsync(4999);
  expect(plansRepository.updateTrainingDates).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledWith('plan', [{ ...move, to_date: '2026-12-26' }]);
  expect(chatRepository.send).toHaveBeenCalledTimes(1);
});

test.each(['undo', 'move back'])('%s cancels all local changes without sending anything', async action => {
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  if (action === 'undo') await session.undo();
  else await session.change(original, [{ ...move, from_date: move.to_date, to_date: move.from_date }]);
  expect(session.preview(original)).toEqual(original);
  expect(session.state.getState().undoable).toBeUndefined();
  await session.flush();
  expect(plansRepository.updateTrainingDates).not.toHaveBeenCalled();
  expect(chatRepository.send).not.toHaveBeenCalled();
});

test('409 rolls back and invalidates the plan without retrying or sending chat', async () => {
  jest.mocked(plansRepository.updateTrainingDates).mockRejectedValue(new ApiError('network', 'changed', { status: 409 }));
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  await session.flush();
  expect(session.preview(original)).toEqual(original);
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
  expect(chatRepository.send).not.toHaveBeenCalled();
});

test.each([true, false])('one retry with identical dates after transport failure, recovered=%s', async recovered => {
  const update = jest.mocked(plansRepository.updateTrainingDates).mockRejectedValueOnce(new ApiError('network', 'timeout'));
  if (!recovered) update.mockRejectedValueOnce(new ApiError('network', 'offline'));
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  await session.flush();
  expect(update.mock.calls).toEqual(Array(2).fill(['plan', [move]]));
  expect(chatRepository.send).toHaveBeenCalledTimes(recovered ? 1 : 0);
  if (!recovered) expect(session.preview(original)).toEqual(original);
});

test('a cold session restores the preview without undo and submits immediately, scoped to its owner', async () => {
  jest.useFakeTimers();
  const first = new WeekDateSession('student', client);
  await first.change(original, [move]);
  const clientID = first.state.getState().undoable!.clientID;
  jest.clearAllTimers();
  const other = new WeekDateSession('other', client);
  await other.restore();
  expect(other.preview(original)).toBe(original);
  const next = new WeekDateSession('student', client);
  let finish!: (response: typeof result) => void;
  jest.mocked(plansRepository.updateTrainingDates).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await next.restore();
  expect(next.state.getState().undoable).toBeUndefined();
  expect(next.preview(original)?.days[0].shifted_to_date).toBe('2026-12-24');
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
  finish(result);
  await next.flush();
  expect(chatRepository.send).toHaveBeenCalledWith('chat', expect.any(String), clientID);
  await new WeekDateSession('student', client).restore();
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
});

test('after PUT succeeded, a restart during chat sends the stored text without repeating PUT', async () => {
  const first = new WeekDateSession('student', client);
  let started!: () => void;
  const sending = new Promise<void>(resolve => { started = resolve; });
  let finish!: () => void;
  jest.mocked(chatRepository.send).mockImplementationOnce(() => new Promise(resolve => {
    started();
    finish = () => resolve({ message: { id: 'sent' } } as Awaited<ReturnType<typeof chatRepository.send>>);
  }));
  await first.change(original, [move]);
  const initial = first.flush();
  await sending;
  const next = new WeekDateSession('student', client);
  await next.restore();
  finish();
  await Promise.all([initial, next.flush()]);
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
  expect(chatRepository.send).toHaveBeenCalledTimes(1);
});

const eligible = { safe: true, defer: false, shown: false, canMove: true, returning: false };

test('intro stays hidden when unreadable, remembers acknowledgement locally and retries a failed write on restart', async () => {
  const get = jest.spyOn(plansRepository, 'seenIntros').mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ seen: ['student_week_dates'] }).mockResolvedValue({ seen: [] });
  const put = jest.spyOn(plansRepository, 'acknowledgeWeekDates').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const session = new WeekDateSession('student', client);
  expect(await session.introduce(eligible)).toBeUndefined();
  expect(await session.introduce(eligible)).toBeUndefined();
  expect(await session.introduce(eligible)).toBe('student_week_dates');
  await session.acknowledge();
  expect(await session.introduce(eligible)).toBeUndefined();
  const next = new WeekDateSession('student', client);
  await next.restore();
  expect(put).toHaveBeenCalledTimes(2);
  expect(get).toHaveBeenCalledTimes(3);
});

test('unbound student keeps the successful change and receives a date-only receipt', async () => {
  jest.mocked(chatRepository.open).mockRejectedValue(new ApiError('backend', 'unbound', { status: 403, code: 'CHAT_BIND_REQUIRED' }));
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  await session.flush();
  expect(session.state.getState().receipt).toBe('已调整');
  expect(chatRepository.send).not.toHaveBeenCalled();
  expect(client.getQueryData(key)).toMatchObject({ days: [{ shifted_to_date: move.to_date }] });
});

test('a later batch from the same week waits for the first PUT and wins the cache', async () => {
  const session = new WeekDateSession('student', client);
  let release!: () => void;
  const first = new Promise<typeof result>(resolve => { release = () => resolve(result); });
  const update = jest.mocked(plansRepository.updateTrainingDates).mockReturnValueOnce(first)
    .mockResolvedValue({ ...result, days: [{ ...result.days[0], date: '2026-12-26' }] });
  await session.change(original, [move]);
  const saving = session.flush();
  await session.change(original, [{ ...move, from_date: move.to_date, to_date: '2026-12-26' }]);
  const second = session.flush();
  const early = update.mock.calls.length;
  release();
  await Promise.all([saving, second]);
  expect(early).toBe(1);
  expect(client.getQueryData(key)).toMatchObject({ days: [{ shifted_to_date: '2026-12-26' }] });
});

test('a transient local write failure during undo cannot resurrect a cancelled adjustment on relaunch', async () => {
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('write failed'));
  await session.undo();
  const next = new WeekDateSession('student', client);
  await next.restore();
  await next.flush();
  expect(plansRepository.updateTrainingDates).not.toHaveBeenCalled();
});

test('logout waits for the date save but a stalled chat cannot block sign-out', async () => {
  const session = new WeekDateSession('student', client);
  let release!: () => void;
  jest.mocked(chatRepository.open).mockReturnValueOnce(new Promise(resolve => {
    release = () => resolve({ conversation: { id: 'chat', other_party: { display_name: 'Sam' } } as Conversation });
  }));
  await session.change(original, [move]);
  await session.beforeLogout();
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
  expect(client.getQueryData(key)).toMatchObject({ days: [{ shifted_to_date: move.to_date }] });
  release();
  await session.flush();
});

test('undo clears the durable entry even when both local writes fail', async () => {
  const session = new WeekDateSession('student', client);
  await session.change(original, [move]);
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('full')).mockRejectedValueOnce(new Error('full'));
  await session.undo();
  const next = new WeekDateSession('student', client);
  await next.restore();
  await next.flush();
  expect(plansRepository.updateTrainingDates).not.toHaveBeenCalled();
});

test('a chat reply from the previous login cannot erase the same student’s newer release', async () => {
  jest.useFakeTimers();
  const previous = new WeekDateSession('student', client);
  let started!: () => void, release!: () => void;
  const sending = new Promise<void>(resolve => { started = resolve; });
  jest.mocked(chatRepository.send).mockImplementationOnce(() => new Promise(resolve => {
    started();
    release = () => resolve({ message: { id: 'late' } } as Awaited<ReturnType<typeof chatRepository.send>>);
  }));
  await previous.change(original, [move]);
  const oldFlight = previous.flush();
  await sending;
  const user = useSessionStore.getState().user!;
  useSessionStore.setState({ user: null });
  useSessionStore.setState({ user: { ...user } });
  const current = new WeekDateSession('student', client);
  const later = { ...move, from_date: move.to_date, to_date: '2026-12-26' };
  await current.change(original, [later]);
  jest.clearAllTimers();
  release();
  await oldFlight;
  const reopened = new WeekDateSession('student', client);
  await reopened.restore();
  await reopened.flush();
  expect(plansRepository.updateTrainingDates).toHaveBeenLastCalledWith('plan', [later]);
});

test('two releases across plan weeks keep the first undo position, one PUT and one ordered message', async () => {
  const session = new WeekDateSession('student', client);
  const origin = { monday: '2026-12-21', dayID: 'prior' };
  const tuesday = { ...move, day_id: 'tue', ordinal: 3, week: 2, from_date: '2026-12-22', coach_date: '2026-12-22', to_date: '2026-12-23' };
  const wednesday = { ...move, week: 3, ordinal: 1 };
  await session.change(original, [wednesday], origin);
  await session.change(original, [tuesday], { ...origin, dayID: 'd2' });
  expect(session.state.getState().undoable?.origin).toEqual(origin);
  expect(plansRepository.updateTrainingDates).not.toHaveBeenCalled();
  await session.flush();
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(1);
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledWith('plan', [tuesday, wednesday]);
  expect(chatRepository.send).toHaveBeenCalledTimes(1);
  expect(chatRepository.send).toHaveBeenCalledWith('chat',
    '我调整了训练日期\nW2D3 周二 12/22 → 周三 12/23\nW3D1 周三 12/23 → 周四 12/24', expect.any(String));
});

test.each([false, true])('a CN28 week record resumes with its text and client ID, saved=%s', async saved => {
  const old = { day_id: 'd2', ordinal: 2, from_date: '2026-12-23', to_date: '2026-12-24', coach_date: '2026-12-23' };
  await AsyncStorage.setItem('training.week-dates.v1.student', JSON.stringify([{
    planId: 'plan', week: 4, coachId: 'coach', clientID: 'prior-id', message: 'stored text', changes: [old], saved,
  }]));
  const session = new WeekDateSession('student', client);
  await session.restore();
  await session.flush();
  const reopened = new WeekDateSession('student', client);
  await reopened.restore();
  await reopened.flush();
  expect(plansRepository.updateTrainingDates).toHaveBeenCalledTimes(saved ? 0 : 1);
  if (!saved) expect(plansRepository.updateTrainingDates).toHaveBeenCalledWith('plan', [move]);
  expect(chatRepository.send).toHaveBeenCalledTimes(1);
  expect(chatRepository.send).toHaveBeenCalledWith('chat', 'stored text', 'prior-id');
});

test('141 introduction priority and safety allow only one per launch', () => {
  const ready = { safe: true, defer: false, shown: false, canMove: true, returning: true, seen: [] as string[] };
  expect(nextTrainingIntro(ready)).toBe('student_week_dates');
  const second = { ...ready, seen: ['student_week_dates'] };
  expect(nextTrainingIntro(second)).toBe('student_history_picker');
  for (const block of [{ safe: false }, { defer: true }, { shown: true }, { returning: false }, { seen: [...second.seen, 'student_history_picker'] }]) {
    expect(nextTrainingIntro({ ...second, ...block })).toBeUndefined();
  }
});

test('141 history receipt survives old server rejection and retries on restart', async () => {
  jest.spyOn(plansRepository, 'seenIntros').mockResolvedValue({ seen: ['student_week_dates'] });
  const put = jest.spyOn(plansRepository, 'acknowledgeHistoryPicker')
    .mockRejectedValueOnce(new ApiError('backend', 'unknown', { status: 400 })).mockResolvedValue(undefined);
  const session = new WeekDateSession('student', client);
  expect(await session.introduce({ ...eligible, returning: true })).toBe('student_history_picker');
  await session.acknowledge('student_history_picker');
  const next = new WeekDateSession('student', client);
  await next.restore();
  expect(await next.introduce({ ...eligible, returning: true })).toBeUndefined();
  expect(put).toHaveBeenCalledTimes(2);
});

test('141 new student is marked seen even if a plan notice defers the history intro', async () => {
  const put = jest.spyOn(plansRepository, 'acknowledgeHistoryPicker').mockResolvedValue(undefined);
  const session = new WeekDateSession('student', client);
  await session.rememberHistory(false);
  expect(put).toHaveBeenCalledTimes(1);
  expect(await session.introduce({ ...eligible, returning: true, canMove: false })).toBeUndefined();
});

test('fix1 failed first history query neither shows nor acknowledges on a later refresh', async () => {
  const session = new WeekDateSession('student', client);
  jest.spyOn(plansRepository, 'seenIntros').mockResolvedValue({ seen: ['student_week_dates'] });
  const put = jest.spyOn(plansRepository, 'acknowledgeHistoryPicker').mockResolvedValue(undefined);
  await session.rememberHistory('failed');
  await session.rememberHistory(false);
  expect(await session.introduce({ ...eligible, returning: true, canMove: false })).toBeUndefined();
  expect(put).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('training.history-picker.v1.student')).toBeNull();
});
