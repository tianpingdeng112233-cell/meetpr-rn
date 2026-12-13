import { afterEach, expect, jest, test } from '@jest/globals';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { act } from 'react-test-renderer';
import { button, render, renderer, texts } from '../test-support/progress-screen';
import { feedbackRepository, planKeys, plansRepository, setsRepository, type SetLog } from '@/api/domains';
import { videosRepository } from '@/api/domains/videos';
import { day, plan, set } from '@/domain/plan/test-fixtures';
import { t } from '@/i18n';
import { UnboundShellContext } from '@/navigation/unbound-shell';
import { VideoPlayback } from '@/features/training/video-upload/VideoPlayback';
import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';
import { resetVideoUploadStoreForTests, useVideoUploadStore } from '@/features/training/video-upload/store';
import { ShellHistoryPage } from '../ShellHistoryPage';
import { TrainingHistoryScreen } from '../TrainingHistoryScreen';
import { TrainingCalendar } from '../calendar/TrainingCalendar';

jest.mock('react-native-video', () => 'Video');
afterEach(() => resetVideoUploadStoreForTests());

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
  expect(texts()).toContain('1×5');
  await act(async () => renderer.root.findByProps({ testID: 'calendar-exercise-ex' }).props.onPress());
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
    expect(texts()).toContain('1×5');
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
  await act(async () => renderer.root.findByProps({ testID: 'calendar-date-' + record.logged_date }).props.onPress());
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
