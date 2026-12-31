import * as build from '@/config/build-track';
import { buildCalendar } from '@/features/history/calendar/calendar-model';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { Image } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { uploadFileParts } from '@/features/training/video-upload/multipart';
import { uploadsRepository } from '@/api/domains/uploads';
import { videoMarkersRepository } from '@/api/domains/video-markers';
import * as SecureStore from 'expo-secure-store';
import { apiRequest, ApiError } from '@/api/client';
import { emailLogin, requestPasswordReset, resetPassword, refreshRequest, emailRegister } from '@/api/auth';
import { accountRepository } from '@/api/domains/account';
import { resetSessionForTests, useSessionStore } from '@/api/session';
import { plansRepository } from '@/api/domains/plans';
import { setsRepository } from '@/api/domains/sets';
import { onboardingRepository } from '@/api/domains/onboarding';
import { exercisesRepository } from '@/api/domains/exercises';
import { bindRepository } from '@/api/domains/bind';
import { feedbackRepository } from '@/api/domains/feedback';
import { chatRepository } from '@/api/domains/chat';
import { readinessRepository } from '@/api/domains/readiness';
import { videosRepository } from '@/api/domains/videos';
import { bodyWeightsRepository } from '@/api/domains/body-weights';
import { localDay } from '@/domain/coach/detail-week';
import { offsetDate } from '../seed';
import { trainingDateTargets, trainingWeekStrip } from '@/domain/plan/week-strip';
import { preTrainingWarmup } from '@/features/training/pre-training-warmup';
import { cursorDay, recommendedDate } from '@/domain/plan/sequence';
import { memoryStorage } from '../memory-storage';
import { decideDemoSkip, resetDemoBackend } from '../backend';
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { ChatSetCardPresentation } from '@/features/chat/set-ref';
import { exerciseDisplayName, setLocaleOverride } from '@/i18n';

jest.mock('expo-secure-store');
jest.mock('expo-file-system/legacy', () => ({ createUploadTask: jest.fn(), cacheDirectory: 'file:///cache/', copyAsync: jest.fn() }));
jest.mock('../../../modules/training-video/android/src/test/resources/base.mp4', () => 42);
const originalFetch = global.fetch;
const originalFlag = process.env.EXPO_PUBLIC_DEMO_MODE;
const storage = new Map<string, string>();
beforeEach(() => {
  process.env.EXPO_PUBLIC_DEMO_MODE = '1';
  storage.clear();
  resetDemoBackend();
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async key => storage.get(key) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => { storage.set(key, value); });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async key => { storage.delete(key); });
  resetSessionForTests();
  global.fetch = jest.fn<typeof fetch>().mockRejectedValue(new Error('Network forbidden'));
});
afterEach(() => {
  global.fetch = originalFetch;
  if (originalFlag === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE; else process.env.EXPO_PUBLIC_DEMO_MODE = originalFlag;
});

test.each<[string, number]>([['default', 20], ['zero', 13]])('139 demo %s has both templates, a done day, an empty day and idempotent completion', async (scene, count) => {
  const old = process.env.EXPO_PUBLIC_DEMO_FINISH_LATER;
  try {
    if (scene === 'zero') process.env.EXPO_PUBLIC_DEMO_FINISH_LATER = scene;
    else delete process.env.EXPO_PUBLIC_DEMO_FINISH_LATER;
    resetDemoBackend();
    await useSessionStore.getState().bootstrap();
    const student = useSessionStore.getState().user!.id;
    const plan = await plansRepository.detail((await plansRepository.list(student)).plans[0].id);
    const index = plan.days.findIndex(day => !day.completed_at);
    const today = plan.days[index];
    const empty = plan.days.find(day => !day.warmup)!;
    expect(today.warmup?.keys).toHaveLength(2);
    expect(preTrainingWarmup(plan, today)).toMatchObject({ count, done: false });
    expect(preTrainingWarmup(plan, plan.days[index - 1])?.done).toBe(true);
    await expect(plansRepository.completeWarmup(empty.id)).rejects.toMatchObject({ status: 409, code: 'WARMUP_NOT_AVAILABLE' });
    const receipt = await plansRepository.completeWarmup(today.id);
    expect(receipt.warmup.done_at).toBeTruthy();
    expect(await plansRepository.completeWarmup(today.id)).toEqual(receipt);
    const refreshed = await plansRepository.detail(plan.id);
    expect(refreshed.days[index]).toEqual({ ...today, warmup: receipt.warmup });
    expect(global.fetch).not.toHaveBeenCalled();
  } finally {
    if (old === undefined) delete process.env.EXPO_PUBLIC_DEMO_FINISH_LATER;
    else process.env.EXPO_PUBLIC_DEMO_FINISH_LATER = old;
  }
});

test('S1: existing student readers validate demo DTOs without fetch; unknown routes retain ApiError 404', async () => {
  const { user } = await emailLogin({ email: 'any@example.test', password: '' });
  await useSessionStore.getState().loginWithEmail({ email: 'any@example.test', password: '' });
  const { plans } = await plansRepository.list(user.id);
  const plan = await plansRepository.detail(plans[0].id);
  expect(plan.days).toHaveLength(24);
  expect((await setsRepository.range(user.id, { from: plan.start_date, to: plan.end_date })).logs.length).toBeGreaterThan(0);
  expect((await onboardingRepository.get(user.id))?.weight_kg).toBe('83.50');
  expect((await exercisesRepository.list()).exercises).toHaveLength(12);
  expect((await bindRepository.mine()).bind_request?.status).toBe('accepted');
  expect((await feedbackRepository.list(user.id)).items).toHaveLength(3);
  const { conversations } = await chatRepository.list();
  const { messages } = await chatRepository.messages(conversations[0].id);
  expect(messages).toHaveLength(5);
  expect(messages.find(message => message.set_ref)?.set_ref?.source).toBe('planned');
  expect((await readinessRepository.get(user.id, gymDayToday())).checkin).toBeNull();
  expect((await videosRepository.list(user.id)).videos).toEqual([]);
  await expect(apiRequest('/not-implemented')).rejects.toMatchObject({ status: 404 });
  await expect(apiRequest('/not-implemented')).rejects.toBeInstanceOf(ApiError);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('rework 1: the student shares today’s planned squat as a training card through the message reader', async () => {
  await useSessionStore.getState().bootstrap();
  const student = useSessionStore.getState().user!.id;
  const { conversations } = await chatRepository.list();
  const { messages } = await chatRepository.messages(conversations[0].id);
  const shared = messages.find(message => message.set_ref)!;
  const plan = await plansRepository.detail((await plansRepository.list(student)).plans[0].id);
  const today = plan.days.find(day => !day.completed_at)!;
  const set = today.exercises[0].sets[0];

  expect(ChatSetCardPresentation(shared)).toEqual({
    setRef: expect.objectContaining({
      source: 'planned', exerciseName: 'Squat', planSetId: set.id, setLogId: null,
      dayDate: gymDayToday(), setNumber: 1, setTotal: 3, weightKg: set.target_weight, reps: set.target_reps,
    }),
    note: 'Should I keep this weight for today’s squat?',
  });
  expect(shared.sender_id).toBe(student);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('S3: set writes, undo, day completion and profile edits read back through the real repositories', async () => {
  const user = await useSessionStore.getState().loginWithEmail({ email: 'any@example.test', password: '' });
  const { plans } = await plansRepository.list(user.id);
  const plan = await plansRepository.detail(plans[0].id);
  const today = gymDayToday();
  const day = plan.days.find(day => !day.completed_at)!;
  const input = { plan_exercise_id: day.exercises[0].id, set_index: 0, weight_kg: '152.5', reps: 5, rpe: '8', completed: true, logged_date: today };
  const saved = await setsRepository.upsert(input);
  const range = { from: plan.start_date, to: plan.end_date };
  expect((await setsRepository.range(user.id, range)).logs.find(log => log.id === saved.id)).toMatchObject(input);
  await setsRepository.upsert({ ...input, completed: false });
  const undone = (await setsRepository.range(user.id, range)).logs.filter(log => log.id === saved.id);
  expect(undone).toHaveLength(1);
  expect(undone[0].completed).toBe(false);
  await plansRepository.completeDay(day.id);
  expect((await plansRepository.detail(plan.id)).days.find(row => row.id === day.id)?.completed_at).toBeTruthy();
  await plansRepository.undoDayCompletion(day.id);
  expect((await plansRepository.detail(plan.id)).days.find(row => row.id === day.id)?.completed_at).toBeNull();
  const profile = { weight_kg: '84.25', competition_date: plan.end_date, target_weight_class: 'IPF · 93 kg', note_to_coach: 'Feeling ready.' };
  await onboardingRepository.upsert(profile);
  expect(await onboardingRepository.get(user.id)).toMatchObject(profile);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('S4: empty token storage cold-starts as the demo student; logout stays anonymous until login', async () => {
  await useSessionStore.getState().bootstrap();
  expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', bootstrapped: true, user: { name: 'Alex Chen', role: 'coached_student' } });
  await useSessionStore.getState().logout();
  await useSessionStore.getState().bootstrap();
  expect(useSessionStore.getState().status).toBe('anonymous');
  await useSessionStore.getState().loginWithEmail({ email: 'anything@example.test', password: 'anything' });
  expect(useSessionStore.getState().user?.name).toBe('Alex Chen');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('S1/S3: chat, feedback and readiness mutations survive their existing readers', async () => {
  await useSessionStore.getState().bootstrap();
  const student = useSessionStore.getState().user!.id;
  const binding = (await bindRepository.mine()).bind_request!;
  const { conversation } = await chatRepository.open(binding.coach_id);
  const sent = await chatRepository.send(conversation.id, 'Session felt good.', 'local-message-1');
  expect((await chatRepository.messages(conversation.id, { since_seq: 5 })).messages).toEqual([sent.message]);
  expect((await chatRepository.send(conversation.id, 'Session felt good.', 'local-message-1')).message.id).toBe(sent.message.id);
  const read = await chatRepository.read(conversation.id, sent.message.id);
  expect(read.unread_count).toBe(0);
  expect((await chatRepository.list()).conversations[0]).toMatchObject({ unread_count: 0, my_last_read: { seq: 6 }, last_message: { preview: 'Session felt good.' } });
  const feedback = (await feedbackRepository.list(student)).items.find(item => !item.read_at)!;
  await feedbackRepository.markRead(feedback.id);
  expect((await feedbackRepository.list(student)).items.find(item => item.id === feedback.id)?.read_at).toBeTruthy();
  const input = { checkin_date: gymDayToday(), sleep_quality: 4, mood: 3, stress: 2, muscle_fatigue: [{ muscle_group: 'quad' as const, severity: 2 }] };
  await readinessRepository.submit(input);
  expect((await readinessRepository.get(student, input.checkin_date)).checkin).toMatchObject(input);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('S1/S3: uploaded video returns its local URI, appears in videos and supports markers without native upload', async () => {
  await useSessionStore.getState().bootstrap();
  const student = useSessionStore.getState().user!.id;
  const plan = await plansRepository.detail((await plansRepository.list(student)).plans[0].id);
  const exercise = plan.days.find(day => !day.completed_at)!.exercises[0];
  const log = await setsRepository.upsert({ plan_exercise_id: exercise.id, set_index: 0, weight_kg: '145', reps: 5, completed: true });
  const session = await uploadsRepository.initiate({ kind: 'set_video', content_type: 'video/mp4', size_bytes: 100, part_count: 1, set_log_id: log.id });
  const nativeUpload = jest.spyOn(FileSystem, 'createUploadTask');
  const onProgress = jest.fn();
  const onPart = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const uri = 'file:///demo-local-recording.mp4';
  const parts = await uploadFileParts(uri, session.part_urls, { signal: new AbortController().signal, onProgress, onPart });
  expect(parts[0].etag).toBeTruthy();
  expect(onProgress).toHaveBeenLastCalledWith(1);
  expect(onPart).toHaveBeenCalledWith(parts[0]);
  expect((await uploadsRepository.complete(session.attachment_id, { parts })).status).toBe('ready');
  expect((await uploadsRepository.url(session.attachment_id)).url).toBe(uri);
  expect((await videosRepository.list(student)).videos).toEqual([expect.objectContaining({ id: session.attachment_id, set_log_id: log.id, exercise_name: 'Squat' })]);
  const conversation = (await chatRepository.list()).conversations[0];
  const shared = await chatRepository.sendSetRef(conversation.id, {
    body: 'Here is my squat.', clientID: 'local-video-share', videoId: session.attachment_id,
    setRef: { v: 1, source: 'logged', exerciseName: 'Squat', setNumber: 1, setTotal: 3, weightKg: '145', reps: 5, dayDate: gymDayToday(), setLogId: log.id },
  });
  expect(shared.message.video_url).toBe(uri);
  expect((await chatRepository.messages(conversation.id)).messages.find(message => message.id === shared.message.id)?.video_url).toBe(uri);
  const marker = await videoMarkersRepository.create(session.attachment_id, 1000, 'Check this frame.');
  expect((await videoMarkersRepository.list(session.attachment_id)).markers).toEqual([marker]);
  await videoMarkersRepository.remove(session.attachment_id, marker.id);
  expect((await videoMarkersRepository.list(session.attachment_id)).markers).toEqual([]);
  await uploadsRepository.remove(session.attachment_id);
  expect((await videosRepository.list(student)).videos).toEqual([]);
  await expect(uploadsRepository.url(session.attachment_id)).rejects.toMatchObject({ status: 404 });
  expect(nativeUpload).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
  nativeUpload.mockRestore();
});

test('S1: account, auth and onboarding lifecycle endpoints succeed locally', async () => {
  await requestPasswordReset({ email: 'any@example.test' });
  await resetPassword({ email: 'any@example.test', code: 'demo', newPassword: '' });
  const registered = await emailRegister({ email: 'any@example.test', password: '', timezone: 'UTC' });
  expect(registered.user.name).toBe('Alex Chen');
  expect((await refreshRequest('anything')).access_token).toBeTruthy();
  await useSessionStore.getState().bootstrap();
  expect((await onboardingRepository.complete()).completed_at).toBeTruthy();
  await accountRepository.changePassword({ old_password: '', new_password: '' });
  const binding = await bindRepository.create({ code: 'ANY', display_name: 'Alex Chen' });
  expect((await bindRepository.mine()).bind_request?.id).toBe(binding.id);
  await bindRepository.cancel(binding.id);
  expect((await bindRepository.mine()).bind_request?.status).toBe('cancelled');
  await accountRepository.deleteAccount();
  expect(global.fetch).not.toHaveBeenCalled();
});


test('108-3 demo body weights read, overwrite today, delete and sync the profile without network', async () => {
  const today = localDay(new Date());
  resetDemoBackend(today);
  const user = await useSessionStore.getState().loginWithEmail({ email: 'any@example.test', password: '' });
  const initial = (await bodyWeightsRepository.list()).records;
  expect(initial.length).toBeGreaterThan(2);
  expect(new Set(initial.map(record => record.recorded_on)).size).toBe(initial.length);
  expect(initial.every(record => record.recorded_on >= offsetDate(today, -29) && record.recorded_on <= today)).toBe(true);
  expect((await onboardingRepository.get(user.id))?.weight_kg).toBe(initial.at(-1)!.weight_kg);
  await bodyWeightsRepository.saveToday('84.00');
  const updated = await bodyWeightsRepository.saveToday('83.75');
  expect(updated).toEqual({ record: { recorded_on: today, weight_kg: '83.75' }, current_weight_kg: '83.75' });
  expect((await bodyWeightsRepository.list()).records.filter(record => record.recorded_on === today)).toEqual([updated.record]);
  expect((await onboardingRepository.get(user.id))?.weight_kg).toBe('83.75');
  await bodyWeightsRepository.remove(today);
  const remaining = (await bodyWeightsRepository.list()).records;
  expect(remaining.some(record => record.recorded_on === today)).toBe(false);
  expect((await onboardingRepository.get(user.id))?.weight_kg).toBe(remaining.at(-1)!.weight_kg);
  for (const record of remaining) await bodyWeightsRepository.remove(record.recorded_on);
  expect(await bodyWeightsRepository.list()).toEqual({ records: [] });
  expect((await onboardingRepository.get(user.id))?.weight_kg).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('110 demo exposes an upcoming cycle, hands off after completion, and reverses on undo', async () => {
  await useSessionStore.getState().bootstrap();
  const studentId = useSessionStore.getState().user!.id;
  const first = await plansRepository.handoff(studentId);
  expect(first.plans).toHaveLength(2);
  expect(first.plans[1].handoff_status).toBe('upcoming');
  const current = await plansRepository.detail(first.current_plan_id!);
  const next = await plansRepository.detail(first.plans[1].id);
  expect(next.days[0].week_number).toBe(1);
  for (const day of current.days.filter(day => !day.completed_at)) await plansRepository.completeDay(day.id);
  expect((await plansRepository.handoff(studentId)).current_plan_id).toBe(next.id);
  await plansRepository.undoDayCompletion(current.days.at(-1)!.id);
  expect((await plansRepository.handoff(studentId)).current_plan_id).toBe(current.id);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('student unbind protects the currently accepted relationship and rejects stale confirmations', async () => {
  await useSessionStore.getState().loginWithEmail({ email: 'any@example.test', password: '' });
  const binding = (await bindRepository.mine()).bind_request!;
  const conflict = { status: 409, code: 'BINDING_CHANGED' };
  await expect(accountRepository.unbind('outdated')).rejects.toMatchObject(conflict);
  expect((await bindRepository.mine()).bind_request).toEqual(binding);
  await accountRepository.unbind(binding.id);
  expect((await bindRepository.mine()).bind_request?.status).toBe('cancelled');
  await expect(accountRepository.unbind(binding.id)).rejects.toMatchObject(conflict);
});

test.each(['2026-12-28', '2027-01-02'])('143 demo on %s lets a late athlete catch up and shift the rest without fetch', async today => {
  const flag = process.env.EXPO_PUBLIC_DEMO_WEEK_DATES;
  try {
    process.env.EXPO_PUBLIC_DEMO_WEEK_DATES = '1';
    resetDemoBackend(today);
    await useSessionStore.getState().bootstrap();
    const student = useSessionStore.getState().user!.id;
    const plan = await plansRepository.detail((await plansRepository.list(student)).plans[0].id);
    expect(plan.plan_weeks).toBe(4);
    expect(plan.days).toHaveLength(12);
    expect(plan.date_window).toEqual({ from: offsetDate(today, -19), to: null });
    const done = plan.days.filter(day => day.completed_at);
    expect(done).toHaveLength(3);
    expect(done[2].coach_date).toBe(offsetDate(today, -16));
    expect(recommendedDate(plan, done[2])).toBe(offsetDate(today, -1));
    expect(done[2].completed_at).toContain(offsetDate(today, -1));
    const pending = plan.days.filter(day => !day.completed_at);
    expect(pending.map(day => recommendedDate(plan, day))).toEqual(
      [-12, -10, -9, -5, -3, -2, 2, 4, 5].map(n => offsetDate(today, n)));
    const changes = trainingDateTargets(trainingWeekStrip(plan, null, today), pending[0].id, true).moves.get(today)!;
    expect(changes).toHaveLength(9);
    const result = await plansRepository.updateTrainingDates(plan.id, changes);
    expect(result.days).toHaveLength(plan.days.length);
    expect(result.date_window).toEqual(plan.date_window);
    await expect(plansRepository.updateTrainingDates(plan.id, changes)).resolves.toEqual(result);
    await expect(plansRepository.updateTrainingDates(plan.id, [{ ...changes[0], to_date: offsetDate(today, 1) }]))
      .rejects.toMatchObject({ status: 409 });
    const fresh = await plansRepository.detail(plan.id);
    expect(fresh.days.find(day => day.id === pending[1].id)).toMatchObject({ coach_date: offsetDate(today, -10), shifted_to_date: offsetDate(today, 2) });
    expect(global.fetch).not.toHaveBeenCalled();
  } finally {
    if (flag === undefined) delete process.env.EXPO_PUBLIC_DEMO_WEEK_DATES;
    else process.env.EXPO_PUBLIC_DEMO_WEEK_DATES = flag;
    resetDemoBackend();
  }
});

test.each([
  ['first', 24, null, '2026-12-30'],
  ['extended', 24, [4, 6, 3], '2026-12-30'],
  ['half', 24, [5, 3, 1], '2027-01-02'],
  ['next', 32, [4, 6, 3], '2026-12-30'],
] satisfies [string, number, number[] | null, string][])('134 %s demo serves real dates and seeds only memory', async (scene, count, prior, first) => {
  const initial = process.env.EXPO_PUBLIC_DEMO_PLAN_NOTICE;
  try {
    process.env.EXPO_PUBLIC_DEMO_PLAN_NOTICE = scene;
    resetDemoBackend('2026-12-24');
    await useSessionStore.getState().loginWithEmail({ email: 'any@example.test', password: '' });
    const binding = (await bindRepository.mine()).bind_request!;
    const { plans, current_plan_id } = await plansRepository.handoff(binding.student_id);
    const live = await plansRepository.detail(plans.at(-1)!.id);
    expect(live.days).toHaveLength(count);
    expect(recommendedDate(live, live.days[scene === 'half' ? 18 : scene === 'extended' ? 16 : 0])).toBe(first);
    const raw = await memoryStorage.getItem('training.plan-notice.v1.' + binding.student_id + '.' + binding.id);
    const positions = { [current_plan_id!]: prior };
    expect(raw ? JSON.parse(raw) : null).toEqual(prior ? { received: positions, known: positions, trainedBefore: false } : null);
    expect(binding.coach_display_name).toBe('陈教练');
    expect(live.name).toBe(scene === 'next' ? '赛前强度期' : '冬季力量期');
  } finally {
    if (initial === undefined) delete process.env.EXPO_PUBLIC_DEMO_PLAN_NOTICE;
    else process.env.EXPO_PUBLIC_DEMO_PLAN_NOTICE = initial;
  }
});

test.each(['now', 'later', 'silent', 'zero'])('135 %s demo starts at the prototype day and leaves the right sets open', async scene => {
  const initial = process.env.EXPO_PUBLIC_DEMO_FINISH_LATER;
  try {
    process.env.EXPO_PUBLIC_DEMO_FINISH_LATER = scene;
    if (scene === 'later') setLocaleOverride('zh-Hant');
    const today = gymDayToday();
    resetDemoBackend(today);
    await useSessionStore.getState().loginWithEmail({ email: 'any@example.test', password: '' });
    const student = useSessionStore.getState().user!.id;
    const { current_plan_id } = await plansRepository.handoff(student);
    const detail = () => plansRepository.detail(current_plan_id!);
    const plan = await detail();
    const logs = async () => (await setsRepository.range(student, { from: plan.start_date, to: offsetDate(today, 1) })).logs;
    const d2 = plan.days[1];
    const current = cursorDay(plan.days, await logs(), today);
    expect(current).toMatchObject({ week_number: 4, day_of_week: scene === 'silent' ? 4 : scene === 'later' ? 6 : 3 });
    expect(d2.exercises.map(ex => ex.sets.length)).toEqual([4, 3, 4, 3]);
    expect(plan.days[2].exercises[2].sets[0]).toMatchObject({ target_weight: '110', target_reps: 8, target_rpe: '7' });
    expect(Boolean(d2.completed_at)).toBe(scene === 'later');
    if (scene === 'later') {
      const { exercises } = await exercisesRepository.list();
      expect(exerciseDisplayName(exercises.find(ex => ex.id === d2.exercises[3].exercise_id)!)).toBe('繩索面拉');
    }
    const recorded = async () => (await logs()).filter(log => d2.exercises.some(ex => ex.id === log.plan_exercise_id));
    expect(await recorded()).toHaveLength(scene === 'zero' ? 0 : 7);
    if (scene === 'silent') {
      await setsRepository.upsert({ plan_exercise_id: current!.exercises[0].id, set_index: 0, weight_kg: '140', reps: 3, completed: true });
      expect((await detail()).days[1].completion_source).toBe('silent');
      expect(await recorded()).toHaveLength(7);
    }
    if (scene === 'now') {
      expect((await plansRepository.completeDay(d2.id)).source).toBe('manual');
      expect(await recorded()).toHaveLength(7);
      await plansRepository.undoDayCompletion(d2.id);
      expect((await detail()).days[1].completed_at).toBeNull();
      expect(await recorded()).toHaveLength(7);
    }
    if (scene === 'zero') {
      await plansRepository.completeDay(d2.id, undefined, { fill_remaining: true });
      expect(await recorded()).toHaveLength(14);
    }
    expect(global.fetch).not.toHaveBeenCalled();
  } finally {
    setLocaleOverride(null);
    if (initial === undefined) delete process.env.EXPO_PUBLIC_DEMO_FINISH_LATER;
    else process.env.EXPO_PUBLIC_DEMO_FINISH_LATER = initial;
  }
});

test.each(['normal', 'active', 'moved', 'double', 'later', 'new', 'noplan', 'unbound'])('141 coached history demo %s', async scene => {
  const before = process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY;
  try {
    process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY = scene;
    resetDemoBackend('2026-12-27');
    await useSessionStore.getState().bootstrap();
    const student = useSessionStore.getState().user!.id;
    const handoff = await plansRepository.handoff(student);
    const bound = scene !== 'unbound';
    expect((await bindRepository.mine()).bind_request?.status === 'accepted').toBe(bound);
    expect(handoff.plans).toHaveLength(!bound || scene === 'noplan' ? 0 : 1);
    const plans = handoff.current_plan_id ? [await plansRepository.detail(handoff.current_plan_id)] : [];
    const { logs } = await setsRepository.range(student, { from: '1970-01-01', to: '2026-12-28', scope: 'all' });
    const model = buildCalendar({ plans, logs, exerciseNames: new Map() }, '2026-12-27');
    expect((await exercisesRepository.list()).exercises).toHaveLength(1234);
    if (scene === 'new' || scene === 'noplan') {
      expect(logs).toEqual([]);
      expect(model.sessions).toHaveLength(scene === 'new' ? 16 : 0);
    } else {
      expect(model.sessions.every(item => !!item.code)).toBe(true);
      const clips = (await videosRepository.list(student)).videos;
      expect(clips.length).toBeGreaterThan(0);
      if (scene === 'normal') {
        const source = jest.spyOn(Image, 'resolveAssetSource').mockReturnValue({ uri: 'asset_base', width: 640, height: 360, scale: 1 });
        try {
          const { url } = await uploadsRepository.url(clips[0].id);
          expect(url).toBe('file:///cache/demo-training.mp4');
          expect(FileSystem.copyAsync).toHaveBeenCalledWith({ from: 'asset_base', to: url });
        } finally { source.mockRestore(); }
      }
      expect(model.days.get('2026-12-10')?.sessions[0].exercises.some(ex => ex.added)).toBe(true);
      if (!bound) expect(model.sessions.every(item => item.status === 'complete')).toBe(true);
      if (scene === 'moved') expect(model.days.get('2026-12-23')?.moved[0].date).toBe('2026-12-24');
      if (scene === 'double') expect(model.days.get('2026-12-26')?.sessions.map(item => item.code)).toEqual(['W4D3', 'W4D4']);
      if (scene === 'later') expect(model.days.get('2026-12-25')?.sessions[0]).toMatchObject({ status: 'complete', completedSets: 4, setCount: 10, minutes: 48 });
      if (scene === 'active' || scene === 'normal') expect(model.days.get('2026-12-27')?.sessions[0]).toMatchObject({
        code: 'W4D4', status: scene === 'active' ? 'active' : 'pending', setCount: 10 });
    }
  } finally {
    if (before === undefined) delete process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY;
    else process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY = before;
  }
});

test('144 demo opens as a bound returning student with unread notes and supports numbered receipts', async () => {
  const original = process.env.EXPO_PUBLIC_DEMO_UPDATE_NOTES;
  try {
    process.env.EXPO_PUBLIC_DEMO_UPDATE_NOTES = '1';
    resetDemoBackend('2026-12-27');
    await useSessionStore.getState().bootstrap();
    const student = useSessionStore.getState().user!.id;
    expect((await bindRepository.mine()).bind_request?.status).toBe('accepted');
    const history = await setsRepository.range(student, { from: '1970-01-01', to: '2026-12-27', scope: 'all' });
    expect(history.logs.length).toBeGreaterThan(0);
    expect(await plansRepository.seenIntros()).toEqual({ seen: [] });
    await plansRepository.acknowledgeUpdate(1);
    expect(await plansRepository.seenIntros()).toEqual({ seen: ['student_update_1'] });
    expect(global.fetch).not.toHaveBeenCalled();
  } finally {
    if (original === undefined) delete process.env.EXPO_PUBLIC_DEMO_UPDATE_NOTES;
    else process.env.EXPO_PUBLIC_DEMO_UPDATE_NOTES = original;
  }
});

test('146 CN demo covers unregistered, taken, signup, SMS reset, link and change without network', async () => {
  const track = jest.replaceProperty(build, 'BUILD_TRACK', 'china');
  const originalBind = process.env.EXPO_PUBLIC_DEMO_PHONE_BIND;
  const phone = '+8613800138000';
  const code = '654321';
  const post = (path: string, body: object) => apiRequest(path, { method: 'POST', body });
  try {
    process.env.EXPO_PUBLIC_DEMO_PHONE_BIND = '1';
    resetDemoBackend();
    await useSessionStore.getState().bootstrap();
    expect(useSessionStore.getState().user).toMatchObject({ name: null, email: 'alex@example.test', phone: null });
    expect(await apiRequest('/app/config')).toEqual({ studentPhoneAuth: true });
    await expect(post('/auth/student/sms', { phone: '+8613800138001', purpose: 'login' })).rejects.toMatchObject({ code: 'STUDENT_NOT_FOUND' });
    await expect(post('/auth/student/sms', { phone: '+8613800138002', purpose: 'register' })).rejects.toMatchObject({ code: 'STUDENT_PHONE_TAKEN' });
    await post('/me/phone/sms', { purpose: 'bind', phone });
    await post('/me/phone', { phone, code });
    expect(await apiRequest('/me')).toMatchObject({ user: { phone } });
    await apiRequest('/me/phone', { method: 'PUT', body: { phone: '+8613800138003', code, password: 'password8' } });
    await post('/auth/student/register', { phone, code, agreed: true });
    expect(await post('/auth/student/sms-login', { phone, code })).toMatchObject({ user: { phone, hasPassword: false } });
    await post('/auth/student/reset-password', { phone, code, password: 'password8' });
    expect(await apiRequest('/me')).toMatchObject({ user: { hasPassword: true } });
    expect(global.fetch).not.toHaveBeenCalled();
  } finally {
    if (originalBind === undefined) delete process.env.EXPO_PUBLIC_DEMO_PHONE_BIND;
    else process.env.EXPO_PUBLIC_DEMO_PHONE_BIND = originalBind;
    track.restore();
  }
});

test('147 demo requests are idempotent and coach decisions change the cursor through plan detail', async () => {
  const previous = process.env.EXPO_PUBLIC_DEMO_DAY_SKIP;
  try {
    process.env.EXPO_PUBLIC_DEMO_DAY_SKIP = '1';
    resetDemoBackend('2026-12-30');
    await useSessionStore.getState().bootstrap();
    const student = useSessionStore.getState().user!.id;
    const id = (await plansRepository.list(student)).plans[0].id;
    const plan = await plansRepository.detail(id);
    expect(plan.day_skip_enabled).toBe(true);
    const missed = cursorDay(plan.days)!;
    expect(recommendedDate(plan, missed)).toBe('2026-12-23');
    const request = (n: number) => plansRepository.requestDaySkip(missed.id, '90000000-0000-4000-8000-00000000000' + n, ' Away ');
    const receipt = await request(1);
    expect(receipt.skip).toMatchObject({ status: 'pending', reason: 'Away', decided_at: null });
    expect(await request(1)).toEqual(receipt);
    expect(await request(2)).toEqual(receipt);
    await plansRepository.removeDaySkip(missed.id);
    await plansRepository.removeDaySkip(missed.id);
    expect(cursorDay((await plansRepository.detail(id)).days)?.skip).toBeNull();
    await request(3);
    decideDemoSkip(missed.id, 'declined');
    expect(cursorDay((await plansRepository.detail(id)).days)?.skip?.status).toBe('declined');
    await request(4);
    decideDemoSkip(missed.id, 'approved');
    expect((await plansRepository.handoff(student)).plans.find(p => p.id === id)?.total_training_days).toBe(plan.days.length - 1);
    expect(recommendedDate(plan, cursorDay((await plansRepository.detail(id)).days)!)).toBe('2026-12-30');
    await plansRepository.removeDaySkip(missed.id);
    expect(cursorDay((await plansRepository.detail(id)).days)?.id).toBe(missed.id);
    expect(global.fetch).not.toHaveBeenCalled();
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_DEMO_DAY_SKIP;
    else process.env.EXPO_PUBLIC_DEMO_DAY_SKIP = previous;
  }
});
