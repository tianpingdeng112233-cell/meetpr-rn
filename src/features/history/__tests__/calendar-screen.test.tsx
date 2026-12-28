import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act } from 'react-test-renderer';
import { button, client, render, renderer, texts } from '../test-support/progress-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resolveColors } from '@/design';
import { plansRepository, setsRepository, type SetLog } from '@/api/domains';
import { videosRepository } from '@/api/domains/videos';
import { WorkoutCalendar } from '@/features/workout-calendar';
import { day, plan, set } from '@/domain/plan/test-fixtures';
import { setLocaleOverride, t } from '@/i18n';
import { importedBaselineFixture } from '../fixtures/imported-baseline';
import { trainingE1RMRepository } from '@/features/training/storage';
import { displayLoad } from '../calendar/CalendarList';
import type { CalendarSet } from '../calendar/calendar-model';
import { useStudentTabsStore } from '@/features/student-tabs';
import * as historyModel from '../model';
import { TrainingHistoryScreen } from '../TrainingHistoryScreen';
import { VideoPlayback } from '@/features/training/video-upload/VideoPlayback';

import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';
import { resetVideoUploadStoreForTests, useVideoUploadStore } from '@/features/training/video-upload/store';
import { videoUploadManager } from '@/features/training/video-upload/manager';
jest.mock('@/features/training/video-upload/manager', () => ({ videoUploadManager: { needsReselection: jest.fn(() => false), retry: jest.fn() } }));
jest.mock('react-native-video', () => 'Video');

const workout = plan([day('day', { exercises: [{ id: 'ex', plan_day_id: 'day', exercise_id: 'bench', is_main_lift: true,
  sort_order: 0, notes: null, sets: [set({ target_value: '75' }), set({ id: 'second', set_number: 2, target_value: '75' })] }] })]);
const recorded: SetLog = { id: 'row', student_id: 'student', plan_exercise_id: 'ex', exercise_id: 'bench', set_index: 0,
  weight_kg: '80', reps: 5, completed: true, assumed: false, failed: false, adhoc: false, rpe: '8',
  logged_date: '2026-09-07', logged_at: '2026-09-07T10:00:00Z' };
const tap = async (id: string) => { await act(async () => renderer.root.findByProps({ testID: id }).props.onPress()); };

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick'] });
  jest.setSystemTime(new Date(2026, 9, 7, 12));
});
afterEach(() => { jest.useRealTimers(); });
const month = async (date = '2026-09') => { await tap('calendar-month'); await tap('month-' + date); };
const mode = async (name: string) => { await tap('calendar-mode'); await tap('mode-' + name); };

async function launch() {
  setLocaleOverride('zh');
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [workout] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(workout);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [recorded] });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [{ id: 'film', set_log_id: 'row', plan_exercise_id: 'ex',
    created_at: recorded.logged_at, logged_at: recorded.logged_at, exercise_name: null, set_index: 0, weight_kg: '80', reps: 5,
    content_type: 'video/mp4', size_bytes: 100, filename: null }] });
  await render(<TrainingHistoryScreen />);
}

test('141 opens this month despite unfinished September, action opens detail and read-only replay', async () => {
  await launch();
  expect(texts()).toContain('10月');
  expect(texts()).not.toContain('2×5');
  await month();
  await mode('moves');
  await tap('move-2026-09-07-0-0');
  expect(texts()).toContain('训练详情');
  expect(texts()).toContain('原 75');
  expect(texts()).toContain('RPE');
  await act(async () => button(t('chat.playVideo')).props.onPress());
  const player = renderer.root.findByType(VideoPlayback);
  expect(player.props).toMatchObject({ readOnly: true, attachmentId: 'film' });
  await act(async () => player.props.onClose());
  expect(texts()).toContain('原 75');
  await tap('detail-ex');
  expect(texts()).not.toContain('RPE');
  await tap('calendar-back');
  expect(texts()).not.toContain('2×5');
});

test('141 month selection feeds stats and keeps its yearly switch', async () => {
  await launch();
  await month();
  await tap('calendar-stats');
  expect(texts()).toContain('每周明细');
  expect(texts()).toContain('已上传视频');
  expect(texts()).toContain('日均时长');
  await tap('calendar-year');
  expect(texts()).toContain('每月明细');
  await tap('calendar-back');
  expect(texts()).toContain('9月');
});

test('e1RM gains use the accessible calendar gold in both schemes', () => {
  expect(resolveColors('light').trainingStatGain).toBe('#896400');
  expect(resolveColors('dark').trainingStatGain).toBe('#FFDA47');
});

test('multiple sessions and multiple redirects sharing a recommended date remain independently reachable', async () => {
  const days = ['uno', 'dos', 'tres', 'four'].map((id, index) => day(id, { shifted_to_date: '2026-09-09',
    day_of_week: index + 1, actual_completion_date: ['2026-09-09', '2026-09-09', '2026-09-10', '2026-09-11'][index],
    exercises: [{ ...workout.days[0].exercises[0], id: 'exercise-' + id, plan_day_id: id,
      sets: [set({ target_value: String(50 + index) })] }] }));
  const multiple = plan(days);
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [multiple] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(multiple);
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [] });
  await render(<TrainingHistoryScreen />);
  await month();
  for (const id of ['uno', 'dos', 'tres', 'four']) {
    await tap('day-2026-09-09');
    await tap('choose-' + id);
    expect(renderer.root.findByProps({ testID: 'detail-exercise-' + id })).toBeDefined();
    await tap('calendar-back');
  }
});

test('the video cap and neutral e1RM title are visible in statistics', async () => {
  await launch();
  await month();
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: Array.from({ length: 100 }, (_, index) => ({
    id: 'cap-' + index, set_log_id: 'row', plan_exercise_id: 'ex', created_at: recorded.logged_at,
    logged_at: recorded.logged_at, exercise_name: null, set_index: 0, weight_kg: '80', reps: 5,
    content_type: 'video/mp4', size_bytes: 100, filename: null,
  })) });
  await tap('calendar-stats');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(texts()).toContain('e1RM 变化');
  expect(texts().some(value => value.startsWith('≥100'))).toBe(true);
  expect(texts()).toContain(t('student.calendar.videoLimit'));
});

// 原因未知：run 52296967636 上超过 5 秒一次，云端平时 232–554ms（run 52300747608 四份样本）。
// 放宽只为不拦切包；15 秒再超时就按卡住排查。
test('an imported day without a plan displays its original sets and supplies the first normal estimate', async () => {
  setLocaleOverride('zh');
  const fixture = importedBaselineFixture();
  const logs = fixture.logs.slice(0, 10).map(row => ({ ...row, student_id: 'student', plan_day_id: null,
    filled_by: null, plan_exercise_id: row.assumed ? 'from-sheet' : 'measured' }));
  const points = fixture.oldPoints.slice(0, 10).map(point => ({ ...point, studentId: 'student', confidence: 'normal' as const }));
  jest.mocked(setsRepository.range).mockResolvedValue({ logs });
  jest.mocked(trainingE1RMRepository.historySnapshot).mockResolvedValue({ points, revision: 0 });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [] });
  await render(<TrainingHistoryScreen />);
  await month('2026-07');
  await mode('moves');
  await tap('move-2026-07-10-0-0');
  expect(texts()).toEqual(expect.arrayContaining(['130', '115', '5', '导入']));
  expect(texts()).not.toContain('代填');
  expect(texts()).toContain('0 / 5');
  await tap('calendar-back');
  await tap('calendar-stats');
  const first = Math.max(...points.filter(point => point.origin === 'imported').map(point => point.e1RMKg));
  expect(texts()).toContain(String(Math.round(first * 10) / 10));
}, 15000);

test('calendar can display a full cycle without constructing legacy history weeks', async () => {
  const legacyWeeks = jest.spyOn(historyModel, 'buildHistoryWeeks');
  await launch();
  await month();
  await mode('detail');
  expect(texts().some(text => text.startsWith('1×5'))).toBe(true);
  expect(legacyWeeks).not.toHaveBeenCalled();
});

test('one actual set plus four imported sets shows 1/5 for both the day and the exercise', async () => {
  setLocaleOverride('zh');
  const logs = importedBaselineFixture().logs.slice(0, 5).map((row, i) => ({
    ...row, student_id: 'student', assumed: i !== 0, plan_day_id: null, filled_by: null,
  }));
  jest.mocked(setsRepository.range).mockResolvedValue({ logs });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [] });
  await render(<TrainingHistoryScreen />);
  await month('2026-07');
  await mode('moves');
  await tap('move-2026-07-10-0-0');
  expect(texts()).toEqual(expect.arrayContaining(['1 / 5', '1/5', '导入']));
});

test('137 calendar and day detail show the compact bodyweight summary with the full spoken name', async () => {
  const exercise = workout.days[0].exercises[0];
  const bodyweight = plan([day('day', { exercises: [{ ...exercise,
    sets: exercise.sets.map(item => ({ ...item, load_mode: 'bodyweight' as const })),
  }] })]);
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [bodyweight] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(bodyweight);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [{ ...recorded, weight_kg: '10' }] });
  await render(<TrainingHistoryScreen />);
  await month();
  await mode('detail');
  expect(texts()).toContain('BW+10');
  expect(renderer.root.findByProps({ testID: 'move-2026-09-07-0-0' }).props.accessibilityLabel).toContain('Bodyweight+10');
  await tap('move-2026-09-07-0-0');
  expect(texts()).toContain('BW+10');
});

test('141 list opens two workouts, shortfall, later, moved date, rest and replay in place', async () => {
  setLocaleOverride('zh');
  const moved = plan(['first', 'second'].map((id, i) => day(id, { day_of_week: i + 1,
    actual_completion_date: '2026-09-07', completed_at: recorded.logged_at,
    exercises: [{ ...workout.days[0].exercises[0], id, plan_day_id: id }] })));
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [moved] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(moved);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [{ ...recorded, plan_exercise_id: 'first', reps: 3 },
    { ...recorded, id: 'added', plan_day_id: 'first', plan_exercise_id: null, adhoc: true, exercise_id: 'row' }] });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [{ id: 'film', set_log_id: 'row', plan_exercise_id: 'first',
    created_at: recorded.logged_at, logged_at: recorded.logged_at, exercise_name: null, set_index: 0, weight_kg: '80', reps: 3,
    content_type: 'video/mp4', size_bytes: 100, filename: null }] });
  await render(<TrainingHistoryScreen />);
  await month();
  await mode('list');
  expect(texts()).toEqual(expect.arrayContaining(['W1D1', 'W1D2', '自加']));
  expect(texts().some(text => text.includes('3/5'))).toBe(true);
  await act(async () => button(t('chat.playVideo')).props.onPress());
  await act(async () => renderer.root.findByType(VideoPlayback).props.onClose());
  await tap('day-2026-09-09');
  expect(texts()).toContain('休息');
  await tap('day-2026-09-08');
  await tap('moved-second');
  await tap('list-first');
  expect(texts()).toContain('训练详情');
});

test('141 consecutive grid loads use intensity without kilograms and list shows excess reps', async () => {
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [workout] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(workout);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [{ ...recorded, weight_kg: null },
    { ...recorded, id: 'other', set_index: 1, reps: 6 }] });
  await render(<TrainingHistoryScreen />);
  await month();
  await mode('detail');
  expect(renderer.root.findByProps({ testID: 'move-2026-09-07-0-0' }).props.accessibilityLabel).toContain('RPE 8');
  await mode('list');
  expect(texts().some(text => text.includes('6/5'))).toBe(true);
});

test('141 includes plan boundary months and replays set attachments outside the video wall', async () => {
  const extended = { ...workout, start_date: '2026-08-31', end_date: '2027-01-01',
    days: workout.days.map(day => ({ ...day, shifted_to_date: '2026-09-07' })) };
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [extended] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(extended);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [{ ...recorded, ready_video_id: 'older' }] });
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [] });
  await render(<TrainingHistoryScreen />);
  expect(renderer.root.findByType(WorkoutCalendar).props).toMatchObject({ startMonth: '2026-08', endMonth: '2027-01' });
  await month();
  await mode('list');
  await act(async () => button(t('chat.playVideo')).props.onPress());
  expect(renderer.root.findByType(VideoPlayback).props.attachmentId).toBe('older');
});

test('141 failed list chip retries only its original set and leaves the selected date in place', async () => {
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:old-local': {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: recorded.id,
  } } });
  try {
    await launch();
    await month();
    await mode('list');
    const retry = button(t('student.videoDelivery.notUploaded') + ' · ' + t('student.videoAttachmentV3Controls.copy009'));
    await act(async () => retry.props.onPress());
    expect(videoUploadManager.retry).toHaveBeenCalledWith({ studentId: 'student', stableSetId: 'old-local' }, undefined, undefined);
    expect(renderer.root.findByProps({ testID: 'list-day' })).toBeDefined();
  } finally { resetVideoUploadStoreForTests(); }
});

test('fix1 pending grid and list retain distinct ranges, top-set drops and references', async () => {
  const ref = { ref_row_key: 'top', ref_set_number: 1 };
  const sets = [
    set({ load_mode: 'weight_range', weight_low: '100', weight_high: '110' }),
    set({ load_mode: 'weight_range', weight_low: '110', weight_high: '120' }),
    set({ load_mode: 'free_weight', top_set_drop_kg: '10' }),
    set({ ...ref, load_mode: 'free_weight', top_set_drop_kg: '5' }),
    set({ ...ref, load_mode: 'pct', pct_anchor: 'top_set', target_pct: '92' }),
  ].map((row, i) => ({ ...row, id: String(i), set_number: i + 1 }));
  const pending = plan([day('day', { exercises: [{ ...workout.days[0].exercises[0], sets }] })]);
  jest.mocked(plansRepository.list).mockResolvedValue({ plans: [pending] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(pending);
  await render(<TrainingHistoryScreen />, () => renderer.root.findAllByType(WorkoutCalendar).length > 0);
  await month(); await mode('detail');
  const label = renderer.root.findByProps({ testID: 'move-2026-09-07-0-0' }).props.accessibilityLabel;
  await mode('list');
  const loads = ['100–110', '110–120', 'Top set −10', '−5', '92%'];
  expect([label.split(', ').slice(1), texts()]).toEqual([
    loads.map(load => '1×5 ' + load), expect.arrayContaining(loads),
  ]);
});

test('a recorded set without a weight shows bodyweight only when the coach asked for it', () => {
  setLocaleOverride('zh');
  const load = (values: Partial<CalendarSet>) => displayLoad({ log: { weight_kg: null }, weight: '—', effort: '—', ...values } as CalendarSet);
  expect(load({ target: '自重', effort: '8' })).toBe('自重');
  expect(load({ target: '自重', weight: '10' })).toBe('自重+10');
  expect(load({ effort: '8' })).toBe('RPE 8');
  expect(load({ effort: 'RIR 2' })).toBe('RIR 2');
  expect(load({})).toBe('—');
});

test('a background refresh keeps the calendar on screen and does not recompute unchanged history', async () => {
  await launch();
  await tap('calendar-mode');
  await tap('mode-list');
  const curves = jest.spyOn(historyModel, 'buildGrowthCurves');
  const seen: boolean[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(trainingE1RMRepository.historySnapshot).mockImplementation(async () => { await gate; return { points: [], revision: 0 }; });
  await act(async () => { useStudentTabsStore.setState(state => ({ importedHistoryRefreshToken: state.importedHistoryRefreshToken + 1 })); });
  for (let i = 0; i < 5; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
    seen.push(renderer.root.findAllByType(WorkoutCalendar).length === 1);
  }
  release();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(seen).toEqual(Array(5).fill(true));
  expect(curves.mock.calls.length).toBeLessThanOrEqual(1);
});

test('records fetched again in the background do not send an open calendar back to loading', async () => {
  await launch();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(trainingE1RMRepository.historySnapshot).mockImplementation(async () => { await gate; return { points: [], revision: 0 }; });
  jest.setSystemTime(new Date(2026, 9, 7, 12, 1));
  await act(async () => { void client.invalidateQueries({ predicate: query => query.queryKey[0] !== 'growth-source-points' }); await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(renderer.root.findAllByType(WorkoutCalendar)).toHaveLength(1);
  release();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(renderer.root.findAllByType(WorkoutCalendar)).toHaveLength(1);
});

test('before four in the morning the calendar still marks the training day in progress', async () => {
  jest.setSystemTime(new Date(2026, 9, 8, 2));
  await launch();
  expect(renderer.root.findByType(WorkoutCalendar).props.today).toBe('2026-10-07');
});
