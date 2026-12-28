import { registerStudentTelemetry } from '@/analytics/student-action';
import type { AnalyticsProperties } from '@/analytics/types';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ApiError } from '@/api/client';
import type { PlanDetail } from '@/api/domains/plans';
import { authenticatedRequest, useSessionStore } from '@/api/session';
import { useStudentTabsStore } from '@/features/student-tabs';
import { RestTimer, RING } from '../RestTimer';
import { TodayWorkoutView } from '@/features/training/TodayWorkoutView';
import { setLocaleOverride, t } from '@/i18n';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { AccessibilityInfo, Alert, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import { spacing } from '@/design';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FinishWorkoutButton } from '../FinishWorkoutButton';
import { DayCompletionBanner } from '../CompletionControls';
import { readReview } from '../storage';
import { EMPTY_VIDEO_UPLOAD } from '../video-upload/model';
import { resetVideoUploadStoreForTests, useVideoUploadStore } from '../video-upload/store';


jest.mock('expo-media-library', () => ({}));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-community/netinfo/jest/netinfo-mock'));
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }), useFocusEffect: jest.fn() }));
jest.mock('@/api/session', () => ({
  ...jest.requireActual<typeof import('@/api/session')>('@/api/session'),
  authenticatedRequest: jest.fn(),
}));

const studentId = '10000000-0000-4000-8000-000000000000';
const plan: PlanDetail = {
  id: '30000000-0000-4000-8000-000000000000', coach_id: null, trainee_id: studentId,
  name: 'Strength', start_date: '2026-09-01', end_date: '2026-09-28', plan_weeks: 4,
  source: 'coach', source_template_id: null, status: 'published', kind: 'regular',
  created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z',
  total_shift_days: 0, latest_shift_created_at: null,
  days: [{ id: '40000000-0000-4000-8000-000000000000',
    plan_id: '30000000-0000-4000-8000-000000000000', day_of_week: 1, week_number: 1,
    sort_order: 0, shifted_to_date: null, exercises: [{
      id: '50000000-0000-4000-8000-000000000000', plan_day_id: '40000000-0000-4000-8000-000000000000',
      exercise_id: '60000000-0000-4000-8000-000000000000', is_main_lift: true, sort_order: 0, notes: null,
      sets: [{ id: '70000000-0000-4000-8000-000000000000', plan_exercise_id: '50000000-0000-4000-8000-000000000000',
        set_number: 1, target_reps: 5, target_reps_max: null, intensity_mode: 'weight', target_value: '80',
        set_type: 'working', rest_seconds: 120, coach_note: null, created_at: '2026-09-01T00:00:00Z' }],
    }] }],
};
let renderer: ReactTestRenderer;
let client: QueryClient;
let servedPlan: PlanDetail;
let failCompletion = false;

const readStorage = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
beforeEach(() => {
  jest.mocked(AsyncStorage.getItem).mockImplementation(readStorage);
  // Exercise immediate reward and the existing 30s network deadline with reduced motion.
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  jest.mocked(authenticatedRequest).mockClear();
  setLocaleOverride('en');
  mockNavigate.mockClear();
  jest.mocked(useFocusEffect).mockClear();
  failCompletion = false;
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  servedPlan = plan;
  useSessionStore.setState({ user: { id: studentId, phone: '', role: 'coached_student', created_at: plan.created_at } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  jest.mocked(authenticatedRequest).mockImplementation(async (path) => {
    if (path.endsWith('/plans')) return { plans: [servedPlan] } as never;
    if (path === `/plans/${plan.id}`) return servedPlan as never;
    if (path === '/exercises') return { exercises: [] } as never;
    if (path.endsWith('/onboarding')) return null as never;
    if (path.endsWith('/feedback')) return { items: [] } as never;
    if (path.includes('/sets')) return { logs: [{ id: 'log', student_id: studentId, plan_exercise_id: plan.days[0].exercises[0].id, exercise_id: plan.days[0].exercises[0].exercise_id, set_index: 0, weight_kg: '80', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' }] } as never;
    if (path.endsWith('/complete')) {
      if (failCompletion) throw new Error('Offline');
      servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: '2026-09-01T12:00:00Z' })) };
      return { id: 'completion', plan_day_id: plan.days[0].id, student_id: studentId, source: 'manual', completed_at: '2026-09-01T12:00:00Z' } as never;
    }
    if (path === '/bind-requests/mine') return { bind_request: null } as never;
    if (path.includes('/readiness')) return { checkin: null } as never;
    throw new Error(`Unexpected request: ${path}`);
  });
});

const mount = async () => {
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
};
const copy = () => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const completedRow = () => renderer.root.findAll(node => node.props.testID === 'training.completedDay');
const press = async (label: string) => {
  await act(async () => { renderer.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === label)[0].props.onPress(); });
};
afterEach(async () => {
  act(() => renderer?.unmount());
  client.clear();
  useSessionStore.setState({ user: null });
  setLocaleOverride(null);
  jest.restoreAllMocks();
  jest.useRealTimers();
  useStudentTabsStore.setState({ trainingHandoff: null });
  await AsyncStorage.clear();
  resetVideoUploadStoreForTests();
});

test('successful settlement opens celebration and direct finish persists review and stays on the completed training day', async () => {
  await mount();
  await act(async () => { renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress(); });
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  await press(t('student.workoutCompletionFlowView.copy003'));
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(await readReview(studentId, plan.days[0].id)).toMatchObject({ completedAt: expect.stringMatching(/^\d{4}-/), reflection: { goal: '', achieved: '', improve: '' } });
  expect(copy()).not.toContain(t('student.workoutCompletionFlowView.copy001'));
});

test('completed-day banner opens review directly and reflection survives reopening', async () => {
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: '2026-09-01T12:00:00Z' })) };
  useStudentTabsStore.setState({ trainingHandoff: { plan: servedPlan, dayID: servedPlan.days[0].id, existingLogs: [] } });
  await mount();
  await press(t('training.finish.past', [1]) + ', ' + t('student.dayCompletionBanner.copy002'));
  expect(copy()).toContain(t('student.sessionSummaryView.copy003'));
  expect(copy()).not.toContain(t('student.workoutCompletionFlowView.copy001'));
  await act(async () => { renderer.root.findAllByType(TextInput)[0].props.onChangeText('Steady pace'); });
  expect((await readReview(studentId, plan.days[0].id))?.reflection.goal).toBe('Steady pace');
  await press(t('student.sessionSummaryView.copy002'));
  expect(mockNavigate).not.toHaveBeenCalled();
  await press(t('training.finish.past', [1]) + ', ' + t('student.dayCompletionBanner.copy002'));
  expect(renderer.root.findAllByType(TextInput)[0].props.value).toBe('Steady pace');
});

test('failed settlement leaves the completion flow closed', async () => {
  failCompletion = true;
  await mount();
  await act(async () => { renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress(); });
  expect(Alert.alert).toHaveBeenCalled();
  expect(copy()).not.toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(await readReview(studentId, plan.days[0].id)).toBeNull();
});

function delayCompletion() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const gate = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete') && options?.method === 'POST') await gate;
    return original(path, options);
  });
  return { resolve, reject, restore: () => jest.mocked(authenticatedRequest).mockImplementation(original) };
}

const complete = async () => {
  await act(async () => {
    renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress();
  });
};

test('completion immediately celebrates while sending, then acknowledges the coach after success', async () => {
  const request = delayCompletion();
  await mount();
  await complete();
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(copy()).toContain('Sending to your coach…');
  expect(copy()).not.toContain('Your coach received your training log');
  await act(async () => { request.resolve(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(copy()).toContain('Your coach received your training log');
  expect(copy()).not.toContain('Sending to your coach…');
});

const expectRetryable = () => {
  expect(copy()).not.toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(completedRow()).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.accessibilityState.disabled).toBe(false);
  expect(copy()).toContain('80');
  expect(Alert.alert).toHaveBeenCalledWith(
    t('student.todayWorkoutScreen.copy001'),
    t('student.todayWorkoutViewModel.copy001'),
    [expect.objectContaining({ onPress: expect.any(Function) })],
    expect.objectContaining({ onDismiss: expect.any(Function) }),
  );
};

test('a 503 closes celebration, restores completion eligibility and keeps the recorded set for retry', async () => {
  const request = delayCompletion();
  await mount();
  await complete();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(completedRow().length).toBeGreaterThan(0);
  await act(async () => { request.reject(new ApiError('server', 'Unavailable', { status: 503 })); });
  expectRetryable();
  request.restore();
  await complete();
  expect(copy()).toContain('Your coach received your training log');
});

test('30 seconds without a response closes a touched celebration and rolls back, ignoring late success', async () => {
  const request = delayCompletion();
  await mount();
  jest.useFakeTimers();
  await complete();
  act(() => renderer.root.findByProps({ testID: 'completion-flow-surface' }).props.onTouchStart());
  await act(async () => { await jest.advanceTimersByTimeAsync(29_999); });
  expect(copy()).toContain('Sending to your coach…');
  expect(completedRow().length).toBeGreaterThan(0);
  await act(async () => { await jest.advanceTimersByTimeAsync(1); });
  expectRetryable();
  await act(async () => { request.resolve(); await jest.advanceTimersByTimeAsync(1); });
  expectRetryable();
});

test('coach receipt follows the completion response without waiting for the plan refresh', async () => {
  const request = delayCompletion();
  await mount();
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let releaseRefresh!: () => void;
  const refresh = new Promise<void>(resolve => { releaseRefresh = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === `/plans/${plan.id}`) await refresh;
    return original(path, options);
  });
  await complete();
  await act(async () => { request.resolve(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  try {
    expect(copy()).toContain('Your coach received your training log');
    expect(copy()).not.toContain('Sending to your coach…');
  } finally {
    await act(async () => { releaseRefresh(); });
  }
});


test('failure after leaving celebration rolls back without reopening it or losing recorded sets', async () => {
  const request = delayCompletion();
  await mount();
  await complete();
  await press(t('student.workoutCompletionFlowView.copy003'));
  expect(mockNavigate).not.toHaveBeenCalled();
  await act(async () => { request.reject(new Error('Offline')); });
  expectRetryable();
});

test('Chinese celebration shows sending until the completion response', async () => {
  setLocaleOverride('zh');
  const request = delayCompletion();
  await mount();
  await complete();
  expect(copy()).toContain('正在发送给教练…');
  await act(async () => { request.resolve(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(copy()).toContain('教练已收到你的训练日志');
  expect(copy()).not.toContain('正在发送给教练…');
});


test('090 all done docks exactly one completion control outside the scroll content', async () => {
  await mount();
  expect(renderer.root.findAllByProps({ testID: 'workout-hero' })).toHaveLength(0);
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  expect(renderer.root.findAllByType(ScrollView)[0].findAllByType(FinishWorkoutButton)).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'workout-completion-dock' })[0].findAllByType(FinishWorkoutButton)).toHaveLength(1);
  expect(renderer.root.findAllByType(DayCompletionBanner)).toHaveLength(0);
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('student.todayWorkoutScreen.copy023') })).toHaveLength(0);
});

test('a completed day docks its banner and undo outside scroll content, and undo reopens the day', async () => {
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date().toISOString() })) };
  const base = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete') && options?.method === 'DELETE') { servedPlan = plan; return undefined as never; }
    return base(path, options);
  });
  await mount();
  const dock = renderer.root.findAllByProps({ testID: 'workout-completion-dock' })[0];
  expect(dock).toBeDefined();
  expect(dock.findAllByProps({ testID: 'training.completedDay' }).length).toBeGreaterThan(0);
  expect(dock.findAllByType(DayCompletionBanner)).toHaveLength(1);
  expect(renderer.root.findAllByType(DayCompletionBanner)).toHaveLength(1);
  expect(dock.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  const undo = dock.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('student.todayWorkoutScreen.copy023'))[0];
  expect(undo).toBeDefined();
  expect(StyleSheet.flatten(undo.props.style).minHeight).toBeGreaterThanOrEqual(spacing.minimumHitTarget);
  const scroll = renderer.root.findAllByType(ScrollView)[0];
  expect(scroll.findAllByProps({ testID: 'training.completedDay' })).toHaveLength(0);
  expect(scroll.findAllByType(DayCompletionBanner)).toHaveLength(0);
  expect(scroll.findAllByProps({ accessibilityLabel: t('student.todayWorkoutScreen.copy023') })).toHaveLength(0);
  expect(copy()).not.toContain(t('student.trainingWeekStrip.completed'));
  expect(copy()).not.toContain(t('student.todayWorkoutScreen.copy024'));
  await act(async () => dock.props.onLayout({ nativeEvent: { layout: { height: 160 } } }));
  // Sets are still open, so the rest ring floats over the page and needs its own room.
  expect(renderer.root.findByType(RestTimer).props.visible).toBe(true);
  expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom).toBe(160 + spacing.md + RING);
  await press(t('student.todayWorkoutScreen.copy023'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path, options]) => path === `/plans/days/${plan.days[0].id}/complete` && options?.method === 'DELETE')).toBe(true);
  expect(renderer.root.findAllByProps({ testID: 'workout-completion-dock' })[0].findAllByType(FinishWorkoutButton)).toHaveLength(1);
  expect(renderer.root.findAllByType(DayCompletionBanner)).toHaveLength(0);
});

test('a day completed eight days ago docks only the banner without undo', async () => {
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date(Date.now() - 8 * 86_400_000).toISOString() })) };
  useStudentTabsStore.setState({ trainingHandoff: { plan: servedPlan, dayID: servedPlan.days[0].id, existingLogs: [] } });
  await mount();
  expect(completedRow().length).toBeGreaterThan(0);
  const dock = renderer.root.findAllByProps({ testID: 'workout-completion-dock' })[0];
  expect(dock).toBeDefined();
  expect(dock.findAllByType(DayCompletionBanner)).toHaveLength(1);
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  expect(renderer.root.findAllByType(ScrollView)[0].findAllByType(DayCompletionBanner)).toHaveLength(0);
  expect(renderer.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('student.todayWorkoutScreen.copy023'))).toHaveLength(0);
});

test('pending undo optimistically restores the completion control without another undo entry', async () => {
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date().toISOString() })) };
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const base = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete') && options?.method === 'DELETE') {
      await pending;
      servedPlan = plan;
      return undefined as never;
    }
    return base(path, options);
  });
  await mount();
  try {
    await press(t('student.todayWorkoutScreen.copy023'));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    const dock = renderer.root.findAllByProps({ testID: 'workout-completion-dock' })[0];
    expect(dock.findAllByProps({ accessibilityLabel: t('student.todayWorkoutScreen.copy023') })).toHaveLength(0);
    expect(dock.findAllByType(DayCompletionBanner)).toHaveLength(0);
    expect(dock.findAllByType(FinishWorkoutButton)).toHaveLength(1);
    expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path, options]) => path.endsWith('/complete') && options?.method === 'DELETE')).toHaveLength(1);
  } finally {
    await act(async () => { release(); await pending; });
  }
});

test('undelivered videos reward first, keep the training progress card after closing, and complete on delivery', async () => {
  const key = `${studentId}:${plan.days[0].exercises[0].sets[0].id}`;
  useVideoUploadStore.setState({ hydrated: true, records: { [key]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploading', setLogId: 'log' } } });
  await mount();
  expect(copy()).toContain('1 video uploading');
  await act(async () => { renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress(); });
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(0);
  await press(t('student.workoutCompletionFlowView.copy003'));
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(copy()).toContain('Uploading videos 0/1');
  await act(async () => { useVideoUploadStore.setState({ records: { [key]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log' } } }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(1);
  expect(copy()).not.toContain('Uploading videos 0/1');
});

test('first tap waits for delayed video storage before deciding delivery, even with synchronized sets', async () => {
  const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
  let release!: (value: string) => void;
  const stored = new Promise<string>(resolve => { release = resolve; });
  jest.spyOn(AsyncStorage, 'getItem').mockImplementation(key => key === 'training.videoUploads.v1' ? stored : read(key));
  await mount();
  await act(async () => { renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress(); });
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(0);
  await act(async () => { release(JSON.stringify({ version: 1, records: {
    [`${studentId}:${plan.days[0].exercises[0].sets[0].id}`]: { ...EMPTY_VIDEO_UPLOAD, status: 'waiting', setLogId: 'log' },
  } })); });
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(0);
});

test.each(['read failure', 'invalid data'])('video storage %s cannot be treated as all videos delivered', async failure => {
  const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
  jest.spyOn(AsyncStorage, 'getItem').mockImplementation(key => key !== 'training.videoUploads.v1' ? read(key)
    : failure === 'read failure' ? Promise.reject(new Error('Storage unavailable')) : Promise.resolve('{"version":1,"records":"broken"}'));
  await mount();
  await act(async () => { renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress(); });
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete')).length).toBe(0);
  expect(useVideoUploadStore.getState().hydrated).toBe(false);
});

test('134 review is only shown on the visible surface, both entrances record opens', async () => {
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({ scope: () => studentId, emit: props => { if (props.action === 'review') events.push(props); } });
  await mount();
  await complete();
  const entry = (entry: string, stage: string) => ({ action: 'review', entry, stage, plan_day_id: plan.days[0].id });
  expect(events).toEqual([entry('reward', 'shown')]);
  await press(t('student.workoutCompletionFlowView.copy002'));
  await press(t('student.sessionSummaryView.copy002'));
  expect(events).toEqual([entry('reward', 'shown'), entry('reward', 'open'), entry('dock', 'shown')]);
  await press(t('training.finish.past', [1]) + ', ' + t('student.dayCompletionBanner.copy002'));
  await press(t('student.sessionSummaryView.copy002'));
  expect(events).toEqual([entry('reward', 'shown'), entry('reward', 'open'), entry('dock', 'shown'), entry('dock', 'open')]);
});

test('134 dismissing before the review button appears records no reward exposure', async () => {
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(false);
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({ scope: () => 'early', emit: props => { if (props.action === 'review') events.push(props); } });
  await mount();
  await complete();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  await press(t('student.workoutCompletionFlowView.copy003'));
  expect(events.filter(event => event.entry === 'reward')).toEqual([]);
});
