import { afterEach, beforeEach, expect, test, jest } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Dimensions, StyleSheet, Text, TextInput } from 'react-native';
import { setLocaleOverride, t, type Locale } from '@/i18n';
import { colors } from '@/design/tokens';
import { day, set } from '@/domain/plan/test-fixtures';
import { synthesizeDrafts } from '../drafts';
import { workoutCompletionPresentation } from '../completion-presentation';
import { FinishConfirmation, WorkoutCompletionFlowView } from '../CompletionControls';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-community/netinfo/jest/netinfo-mock'));

const planDay = day('day', { exercises: [{ id: 'exercise', exercise_id: 'squat', plan_day_id: 'day', sort_order: 0, is_main_lift: true, notes: null, sets: [set()] }] });
const presentation = workoutCompletionPresentation({ planDay, drafts: synthesizeDrafts(planDay, []).map(draft => ({ ...draft, status: 'failed' })), weekCode: 'W1D3', coachName: null, references: new Map(), previousVolumeChangePercent: null, date: '2026-09-09', exerciseNames: new Map([['squat', 'Squat']]) });
let renderer: ReactTestRenderer;
const copy = () => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const press = async (label: string) => { await act(async () => { await renderer.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)[0].props.onPress(); }); };
beforeEach(() => setLocaleOverride('en'));
afterEach(() => { act(() => renderer?.unmount()); jest.useRealTimers(); setLocaleOverride(null); });

test.each<[Locale, number, number, string, string, string, string]>([
  ['en', 400, 1, 'Always mark all done', 'Mark all done', 'Do later', 'Keep training'],
  ['zh', 390, 1, '以后都默认全部完成', '继续训练', '以后补', '全部完成'],
  ['zh-Hant', 320, 1, '以後都預設全部完成', '全部完成', '以後補', '繼續訓練'],
  ['zh', 390, 1.6, '以后都默认全部完成', '全部完成', '以后补', '继续训练'],
])('135 partial confirmation in %s at width %i and scale %f preserves every action', async (locale, width, fontScale, skip, ...actions) => {
  setLocaleOverride(locale);
  const window = jest.spyOn(Dimensions, 'get').mockReturnValue({ width, fontScale, scale: 2, height: 720 });
  try {
    await act(async () => { renderer = create(<FinishConfirmation progress={{ done: 7, total: 14 }} cancel={jest.fn()} later={jest.fn()} confirm={jest.fn()} />); });
    expect(copy().filter(value => /\p{L}/u.test(value))).toEqual([t('training.finish.remaining', [7]), skip, ...actions]);
    expect(renderer.root.findAllByType(Text).every(node => !node.props.numberOfLines)).toBe(true);
  } finally { window.mockRestore(); }
});

test('celebration opens review and review finishes the same full-screen flow', async () => {
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="celebration" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  expect(copy()).toEqual(expect.arrayContaining([t('student.workoutCompletionFlowView.copy001'), 'W1D3']));
  await press(t('student.workoutCompletionFlowView.copy002'));
  expect(copy()).toContain(t('student.sessionSummaryView.copy003'));
  const status = renderer.root.findAllByType(Text).find(node => node.props.children === presentation.exercises[0].statusText)!;
  expect(StyleSheet.flatten(status.props.style).color).toBe(colors.danger);
  await press(t('student.sessionSummaryView.copy002'));
  expect(onFinish).toHaveBeenCalledWith({ goal: '', achieved: '', improve: '' });
});

test('banner entry starts at review, saves each reflection edit, and finish waits for those writes', async () => {
  let releaseWrite!: () => void;
  const writes: string[] = [];
  const onReflectionChange = jest.fn(async (reflection: { goal: string }) => { writes.push(reflection.goal); await new Promise<void>(resolve => { releaseWrite = resolve; }); });
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="review" initialReflection={{ goal: 'Before', achieved: '', improve: '' }} onFinish={onFinish} onReflectionChange={onReflectionChange} />); });
  expect(copy()).toContain(t('student.sessionSummaryView.copy003'));
  expect(copy()).not.toContain(t('student.workoutCompletionFlowView.copy001'));
  await act(async () => { renderer.root.findAllByType(TextInput)[0].props.onChangeText('After'); });
  expect(writes).toEqual(['After']);
  await press(t('student.sessionSummaryView.copy002'));
  expect(onFinish).not.toHaveBeenCalled();
  await act(async () => { releaseWrite(); });
  expect(onFinish).toHaveBeenCalledWith({ goal: 'After', achieved: '', improve: '' });
});

test('celebration can finish directly and repeated finish presses are ignored', async () => {
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="celebration" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  await press(t('student.workoutCompletionFlowView.copy003'));
  await press(t('student.workoutCompletionFlowView.copy003'));
  expect(onFinish).toHaveBeenCalledTimes(1);
});

test('untouched celebration finishes at five seconds using the Done callback', async () => {
  jest.useFakeTimers();
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="celebration" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  expect(copy()).toContain("Closes automatically after 5 seconds");
  await act(async () => { jest.advanceTimersByTime(4999); });
  expect(onFinish).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(onFinish).toHaveBeenCalledWith({ goal: '', achieved: '', improve: '' });
  expect(onFinish).toHaveBeenCalledTimes(1);
});

test('touching any part of the reward cancels autoclose and leaves Done available', async () => {
  jest.useFakeTimers();
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="celebration" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  await act(async () => { jest.advanceTimersByTime(1000); });
  const surface = renderer.root.findByProps({ testID: 'completion-flow-surface' });
  act(() => surface.props.onTouchStart());
  expect(copy()).not.toContain("Closes automatically after 5 seconds");
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(onFinish).not.toHaveBeenCalled();
  await press(t('student.workoutCompletionFlowView.copy003'));
  expect(onFinish).toHaveBeenCalledTimes(1);
});

test('opening the report before the deadline never interrupts reading or reflection edits', async () => {
  jest.useFakeTimers();
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="celebration" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  await act(async () => { jest.advanceTimersByTime(4000); });
  await press(t('student.workoutCompletionFlowView.copy002'));
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(copy()).toContain(t('student.sessionSummaryView.copy003'));
  expect(onFinish).not.toHaveBeenCalled();
});

test('banner review has no timer and an unmounted celebration cannot finish', async () => {
  jest.useFakeTimers();
  const onFinish = jest.fn(async () => {});
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="review" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(onFinish).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  await act(async () => { renderer = create(<WorkoutCompletionFlowView presentation={presentation} initialPhase="celebration" onFinish={onFinish} onReflectionChange={async () => {}} />); });
  act(() => renderer.unmount());
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(onFinish).not.toHaveBeenCalled();
});
