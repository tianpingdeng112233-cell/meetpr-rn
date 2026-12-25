import { expect, jest, test } from '@jest/globals';
import { act } from 'react-test-renderer';
import { button, render, renderer, texts } from '../test-support/progress-screen';
import { resolveColors } from '@/design';
import { plansRepository, setsRepository, type SetLog } from '@/api/domains';
import { videosRepository } from '@/api/domains/videos';
import { day, plan, set } from '@/domain/plan/test-fixtures';
import { setLocaleOverride, t } from '@/i18n';
import { importedBaselineFixture } from '../fixtures/imported-baseline';
import { trainingE1RMRepository } from '@/features/training/storage';
import * as historyModel from '../model';
import { TrainingHistoryScreen } from '../TrainingHistoryScreen';
import { VideoPlayback } from '@/features/training/video-upload/VideoPlayback';

jest.mock('react-native-video', () => 'Video');

const workout = plan([day('day', { exercises: [{ id: 'ex', plan_day_id: 'day', exercise_id: 'bench', is_main_lift: true,
  sort_order: 0, notes: null, sets: [set({ target_value: '75' }), set({ id: 'second', set_number: 2, target_value: '75' })] }] })]);
const recorded: SetLog = { id: 'row', student_id: 'student', plan_exercise_id: 'ex', exercise_id: 'bench', set_index: 0,
  weight_kg: '80', reps: 5, completed: true, assumed: false, failed: false, adhoc: false, rpe: '8',
  logged_date: '2026-09-07', logged_at: '2026-09-07T10:00:00Z' };
const tap = async (id: string) => { await act(async () => renderer.root.findByProps({ testID: id }).props.onPress()); };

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

test('calendar starts focused, month shows names only, details expand and uploaded camera opens read-only replay', async () => {
  await launch();
  expect(texts()).toContain('9月');
  expect(texts()).toContain('2×5');
  await tap('calendar-month');
  expect(texts()).not.toContain('2×5');
  await tap('calendar-exercise-ex');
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

test('year keeps training dates, opens a month, and monthly/yearly stats preserve the calendar position', async () => {
  await launch();
  await tap('calendar-year');
  expect(texts()).toContain('2026年');
  expect(renderer.root.findByProps({ testID: 'annual-2026-09-07' })).toBeDefined();
  await tap('annual-2026-09');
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
  await tap('calendar-month');
  await tap('calendar-moved-2026-09-09');
  for (const id of ['uno', 'dos', 'tres', 'four']) {
    await tap('calendar-session-' + id);
    expect(renderer.root.findByProps({ testID: 'detail-exercise-' + id })).toBeDefined();
  }
});

test('the video cap and neutral e1RM title are visible in statistics', async () => {
  await launch();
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
  await tap('calendar-month');
  await tap('calendar-exercise-from-sheet');
  expect(texts()).toEqual(expect.arrayContaining(['130', '115', '5', '导入']));
  expect(texts()).not.toContain('代填');
  expect(texts()).toContain('0 / 5');
  await tap('calendar-back');
  await tap('calendar-stats');
  const first = Math.max(...points.filter(point => point.origin === 'imported').map(point => point.e1RMKg));
  expect(texts()).toContain(String(Math.round(first * 10) / 10));
});

test('calendar can display a full cycle without constructing legacy history weeks', async () => {
  const legacyWeeks = jest.spyOn(historyModel, 'buildHistoryWeeks');
  await launch();
  expect(texts()).toContain('2×5');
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
  await tap('calendar-exercise-fixture-plan-exercise');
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
  expect(texts()).toContain('BW+10');
  expect(renderer.root.findByProps({ testID: 'calendar-exercise-ex' }).props.accessibilityLabel).toContain('Bodyweight+10');
  await tap('calendar-exercise-ex');
  expect(texts()).toContain('BW+10');
});
