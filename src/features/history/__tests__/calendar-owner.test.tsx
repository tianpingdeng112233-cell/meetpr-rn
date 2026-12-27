import { bindKeys } from '@/api/domains/bind';
import * as FileSystem from 'expo-file-system/legacy';
import { beforeEach, afterEach, expect, jest, test } from '@jest/globals';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { act } from 'react-test-renderer';
import { button, render, renderer, texts } from '../test-support/progress-screen';
import { ApiError } from '@/api/client';
import { readHistoryLogs, saveHistoryLogs } from '../history-cache';
import { exercisesRepository, feedbackRepository, planKeys, plansRepository, setsRepository, type SetLog } from '@/api/domains';
import * as workoutSnapshot from '@/features/training/set-sync/workout-snapshot';
import { videosRepository } from '@/api/domains/videos';
import { day, plan, set } from '@/domain/plan/test-fixtures';
import { t } from '@/i18n';
import { UnboundShellContext } from '@/navigation/unbound-shell';
import { VideoPlayback } from '@/features/training/video-upload/VideoPlayback';
import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';
import { resetVideoUploadStoreForTests, useVideoUploadStore } from '@/features/training/video-upload/store';
import { ShellHistoryPage } from '../ShellHistoryPage';
import { TrainingHistoryScreen } from '../TrainingHistoryScreen';
import { buildCalendar } from '../calendar/calendar-model';
import { TrainingCalendar } from '../calendar/TrainingCalendar';

jest.mock('expo-file-system/legacy', () => {
  const files = new Map<string, string>();
  return { cacheDirectory: 'file:///cache/',
    readAsStringAsync: async (key: string) => files.get(key) ?? null,
    writeAsStringAsync: async (key: string, value: string) => files.set(key, value),
    moveAsync: async ({ from, to }: { from: string; to: string }) => { files.set(to, files.get(from)!); files.delete(from); },
  };
});

jest.mock('react-native-video', () => 'Video');
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick'] });
  jest.setSystemTime(new Date(2026, 8, 7, 12));
});
afterEach(() => { jest.useRealTimers(); resetVideoUploadStoreForTests(); });

const record: SetLog = { id: 'myrow', student_id: 'student', plan_exercise_id: 'ex', exercise_id: 'bench', set_index: 0,
  weight_kg: '80', reps: 5, completed: true, assumed: false, failed: false, adhoc: false, rpe: '8',
  logged_date: '2026-09-07', logged_at: '2026-09-07T10:00:00Z' };
const old = plan([day('old', { exercises: [{ id: 'ex', plan_day_id: 'old', exercise_id: 'bench', sort_order: 1, is_main_lift: false,
  notes: 'private coach note', sets: [set({ target_value: '175' })] }] }),
  day('future', { day_of_week: 2, exercises: [{ id: 'future-set', exercise_id: 'squat', plan_day_id: 'future',
    sort_order: 1, is_main_lift: true, sets: [set({ target_value: '280' })], notes: null }] })]);

function UnboundWithCache() {
  const client = useQueryClient();
  useState(() => {
    client.setQueryData(planKeys.list('student', true), { plans: [old] });
    client.setQueryData(planKeys.detail(old.id), old);
    return true;
  });
  return <UnboundShellContext.Provider value={{ pending: null, openDetails: () => {} }}>
    <ShellHistoryPage page="history"><TrainingHistoryScreen /></ShellHistoryPage>
  </UnboundShellContext.Provider>;
}

test('unbound history skips cached plans and notes, loads only my sets and permits replay without retries or feedback', async () => {
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [old] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(old);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [record, { ...record, id: 'other', student_id: 'another', set_index: 2 }] });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [{ id: 'clip', set_log_id: record.id,
    plan_exercise_id: 'ex', created_at: record.logged_at, logged_at: record.logged_at, exercise_name: null,
    set_index: 0, weight_kg: '80', reps: 5, content_type: 'video/mp4', size_bytes: 100, filename: null }] });
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:old-local': {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: record.id,
  } } });
  await render(<UnboundWithCache />);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(plansRepository.list).not.toHaveBeenCalled();
  expect(plansRepository.detail).not.toHaveBeenCalled();
  const data = renderer.root.findByType(TrainingCalendar).props.data;
  expect(data.plans).toEqual([]);
  expect(data.logs).toEqual([record]);
  expect(texts()).toContain(t('student.calendar.complete'));
  await act(async () => renderer.root.findByProps({ testID: 'entry-2026-09-07-0' }).props.onPress());
  await act(async () => renderer.root.findByProps({ testID: 'detail-ex' }).props.onPress());
  expect(texts()).not.toContain('private coach note');
  expect(texts()).not.toContain(t('student.videoAttachmentV3Controls.copy009'));
  expect(texts()).not.toContain(t('student.added.extra'));
  await act(async () => button(t('chat.playVideo')).props.onPress());
  expect(renderer.root.findByType(VideoPlayback).props).toMatchObject({ readOnly: true, attachmentId: 'clip', onReview: undefined });
  expect(feedbackRepository.list).not.toHaveBeenCalled();
});

test.each([2, 7, 23])('range at local hour %i ends on the next local date for the gate and loaded history', async hour => {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick'] });
  try {
    jest.setSystemTime(new Date(2026, 8, 7, hour, 0, 0));
    jest.mocked(setsRepository.range).mockResolvedValue({ logs: [record] });
    await render(<UnboundWithCache />);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    expect(setsRepository.range).toHaveBeenCalled();
    for (const [, range] of jest.mocked(setsRepository.range).mock.calls) {
      expect(range).toEqual({ from: '1970-01-01', to: '2026-09-08', scope: 'all' });
    }
    expect(texts()).toContain(t('student.calendar.complete'));
  } finally {
    jest.useRealTimers();
  }
});

test('unbound daily history opens each camera when planned sets lack day IDs and the same added exercise belongs to different days', async () => {
  const logs = ['one', 'two'].flatMap(id => [
    { ...record, id, plan_day_id: null, plan_exercise_id: id },
    { ...record, id: id + '-added', exercise_id: 'squat', plan_day_id: id, plan_exercise_id: null, adhoc: true },
  ]);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: logs.map(log => ({
    id: 'clip-' + log.id, set_log_id: log.id, plan_exercise_id: log.plan_exercise_id, created_at: log.logged_at,
    logged_at: log.logged_at, exercise_name: null, set_index: 0, weight_kg: '80', reps: 5, content_type: 'video/mp4',
    size_bytes: 100, filename: null,
  })) });
  await render(<UnboundWithCache />);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  await act(async () => renderer.root.findByProps({ testID: 'day-' + record.logged_date }).props.onPress());
  for (const log of logs) {
    const exerciseId = log.plan_exercise_id ?? 'added:' + log.plan_day_id + ':squat';
    await act(async () => renderer.root.findByProps({ testID: 'detail-' + exerciseId }).props.onPress());
    await act(async () => button(t('chat.playVideo')).props.onPress());
    const player = renderer.root.findByType(VideoPlayback);
    expect(player.props).toMatchObject({ attachmentId: 'clip-' + log.id, readOnly: true, onReview: undefined });
    await act(async () => player.props.onClose());
  }
  expect(plansRepository.list).not.toHaveBeenCalled();
});

test('141 offline cold start restores own numbered and legacy logs without coach snapshots', async () => {
  const uuid = (n: number) => '60000000-0000-4000-8000-00000000000' + n;
  const legacy = { ...record, id: uuid(1), student_id: uuid(2), plan_exercise_id: uuid(3), exercise_id: uuid(4) };
  await saveHistoryLogs(uuid(2), [legacy, { ...legacy, id: uuid(5), plan_session_id: uuid(7), plan_week_number: 7, plan_day_number: 2 },
    { ...legacy, id: uuid(6), plan_week_number: null, plan_day_number: null }, { ...legacy, student_id: uuid(9) }]);
  const restored = await readHistoryLogs(uuid(2));
  expect(restored).toHaveLength(3);
  expect(restored?.[1]).toMatchObject({ plan_session_id: uuid(7), plan_week_number: 7, plan_day_number: 2 });
  expect(restored?.[0].plan_week_number).toBeUndefined();
  expect(await readHistoryLogs(uuid(9))).toBeUndefined();
});

test('141 upgrading offline falls back to only the current account’s previous workout logs', async () => {
  const snapshot = jest.spyOn(workoutSnapshot, 'readWorkoutSnapshot').mockResolvedValue({ plan: old, logs: [record], exercises: [], profile: null } as Awaited<ReturnType<typeof workoutSnapshot.readWorkoutSnapshot>>);
  try {
    expect(await readHistoryLogs('student')).toEqual([record]);
    expect(snapshot).toHaveBeenCalledWith('student');
  } finally { snapshot.mockRestore(); }
});

test('141 unbound cold screen renders cached codes and legacy labels without loading plans', async () => {
  const logs = [record, { ...record, id: 'second', plan_week_number: 7, plan_day_number: 2 }];
  const snapshot = jest.spyOn(workoutSnapshot, 'readWorkoutSnapshot')
    .mockResolvedValue({ plan: old, logs, exercises: [], profile: null } as Awaited<ReturnType<typeof workoutSnapshot.readWorkoutSnapshot>>);
  jest.mocked(setsRepository.range).mockRejectedValue(new ApiError('network', 'offline'));
  try {
    await render(<UnboundWithCache />, () => texts().includes('W7D2'));
    expect(snapshot).toHaveBeenCalled();
    expect(jest.mocked(setsRepository.range).mock.calls.length).toBeLessThanOrEqual(2);
    expect(texts()).toEqual(expect.arrayContaining(['W7D2', t('student.calendar.complete')]));
    expect(plansRepository.list).not.toHaveBeenCalled();
    expect(renderer.root.findByType(TrainingCalendar).props.data.plans).toEqual([]);
  } finally { snapshot.mockRestore(); }
});

test.each([false, true])('fix1 bound offline start restores day codes, status and names from the workout, history file saved=%s', async saved => {
  if (saved) await saveHistoryLogs(record.student_id, [record]);
  const offline = new ApiError('network', 'offline');
  jest.mocked(setsRepository.range).mockRejectedValue(offline);
  jest.mocked(plansRepository.list).mockRejectedValue(offline);
  jest.mocked(exercisesRepository.list).mockRejectedValue(offline);
  jest.spyOn(workoutSnapshot, 'readWorkoutSnapshot').mockResolvedValue({
    plan: old, logs: [record], exercises: [{ id: 'bench', name: 'Bench', name_en: 'Cached bench' }], profile: null,
  } as Awaited<ReturnType<typeof workoutSnapshot.readWorkoutSnapshot>>);
  await render(<TrainingHistoryScreen />, () => renderer.root.findAllByType(TrainingCalendar).length > 0);
  const data = renderer.root.findByType(TrainingCalendar).props.data;
  const sessions = buildCalendar(data, record.logged_date).sessions;
  expect(sessions.map(row => [row.code, row.status])).toEqual([['W1D1', 'active'], ['W1D2', 'pending']]);
  expect(sessions[0].exercises[0].name).toBe('Cached bench');
});

test('fix1 shared history serializes and writes once across observers and retries a failed write', async () => {
  const id = 'shared';
  const toJSON = jest.fn(() => ({ ...record, student_id: id }));
  const logs = [{ ...record, student_id: id, toJSON }];
  const write = jest.spyOn(FileSystem, 'writeAsStringAsync');
  await Promise.all([saveHistoryLogs(id, logs), saveHistoryLogs(id, logs)]);
  await saveHistoryLogs(id, logs);
  expect([toJSON.mock.calls.length, write.mock.calls.length]).toEqual([1, 1]);
  const next = [{ ...record, student_id: id, reps: 8 }];
  write.mockRejectedValueOnce(new Error('full'));
  await expect(saveHistoryLogs(id, next)).rejects.toThrow('full');
  await saveHistoryLogs(id, next);
  expect(write).toHaveBeenCalledTimes(3);
  expect(JSON.parse(write.mock.calls[2][1])).toEqual(next);
});

test('fix1 offline upgrade after changing coach keeps logs without the former plan', async () => {
  function ReboundHistory() {
    const client = useQueryClient();
    useState(() => client.setQueryData(bindKeys.mine, {
      bind_request: { status: 'accepted', student_id: 'student', coach_id: 'new', ended_at: null },
    }));
    return <TrainingHistoryScreen />;
  }
  const offline = new ApiError('network', 'offline');
  jest.mocked(setsRepository.range).mockRejectedValue(offline);
  jest.mocked(plansRepository.list).mockRejectedValue(offline);
  const saved = { ...record, plan_day_id: null, is_warmup: false };
  jest.spyOn(workoutSnapshot, 'readWorkoutSnapshot').mockResolvedValue({
    plan: { ...old, coach_id: 'previous' }, logs: [saved], exercises: [], profile: null,
  });
  await render(<ReboundHistory />, () => renderer.root.findAllByType(TrainingCalendar).length > 0);
  const data = renderer.root.findByType(TrainingCalendar).props.data;
  expect(data.logs).toEqual([saved]);
  expect(data.plans.map((item: typeof old) => item.coach_id)).toEqual([]);
});
