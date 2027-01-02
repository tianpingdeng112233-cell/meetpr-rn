import { resetLaunchForLogin } from '@/features/update-notes/launch';
import { FailureRepsDemo } from '@/features/update-notes/FailureRepsDemo';
import { UpdateNotesDialog } from '@/features/update-notes/UpdateNotesDialog';
import { readReview, trainingE1RMRepository } from '../storage';
import { useStudentTabsStore } from '@/features/student-tabs';
import { registerStudentTelemetry } from '@/analytics/student-action';
import { readEffortChoices, writeEffortChoice } from '../effort-preferences';
import { afterEach, beforeEach, expect, jest, test as jestTest } from '@jest/globals';
import { bind as bindEach } from 'jest-each';
import { resetDemoBackend, demoResponse } from '@/demo/backend';
import { buildDemoSeed, offsetDate } from '@/demo/seed';
import { writeDailyWeight } from '@/features/settings/daily-weight';
import { writeRestPreference } from '@/features/settings/storage';
import { bodyWeightsRepository } from '@/api/domains/body-weights';
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { localDay } from '@/domain/coach/detail-week';
import * as noteOutbox from '@/features/chat/exercise-note-outbox';
import { useExerciseNoteOutbox, flushExerciseNotes } from '@/features/chat/exercise-note-outbox';
import { chatRepository, ChatMessageSchema, ExerciseRefSchema } from '@/api/domains/chat';
import contract from '../__fixtures__/107-contract-provisional.json';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';

import { planKeys, type PlanDetail, type PlanSet } from '@/api/domains/plans';
import { authenticatedRequest, useSessionStore } from '@/api/session';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { LinearGradient } from 'react-native-svg';
import { resolveColors } from '@/design';
import { ColorSchemeProvider } from '@/design/theme';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { NumberPad } from '@/design/NumberPad';
import { ExerciseNoteSheet } from '@/features/chat/ExerciseNoteSheet';
import * as visibility from '@/navigation/student-visibility';
import { ChatExerciseNoteCard } from '@/features/chat/ChatExerciseNoteCard';
import { TodayWorkoutView } from '@/features/training/TodayWorkoutView';
import { CoachDayDetailView } from '@/features/coach/student-detail/CoachDayDetailView';
import { setLocaleOverride, t, type Locale } from '@/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { Profiler } from 'react';
import { AccessibilityInfo, ActivityIndicator, Alert, AppState, Dimensions, Text, TextInput, Modal, ScrollView, StyleSheet, Vibration, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { MeetWeightStrip } from '../MeetWeightStrip';
import { TrainingWeekStrip } from '../TrainingWeekStrip';
import * as trainingConstants from '../constants';
import { RestTimer, type RestTimerHandle } from '../RestTimer';
import * as restNotifications from '../rest-timer-notification';
import { AllDayBody } from '../AllDayBody';
import { ExercisePicker } from '@/features/exercise-picker';
import { FinishWorkoutButton } from '../FinishWorkoutButton';
import { DayCompletionBanner, WorkoutCompletionFlowView } from '../CompletionControls';
import { VideoAttachmentControls } from '../video-upload/VideoAttachmentControls';
import { readWorkoutSnapshot, saveWorkoutSnapshot, updateSnapshotPlan } from '../set-sync/workout-snapshot';
import { accountSetSync } from '../set-sync/runtime';
import { SetSyncQueue } from '../set-sync/queue';
import * as e1rmLive from '../e1rm-live';
import { ApiError } from '@/api/client';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { VideoPlayback } from '../video-upload/VideoPlayback';
import { EMPTY_VIDEO_UPLOAD } from '../video-upload/model';
import { uploadsRepository } from '@/api/domains/uploads';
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
const initialAppState = AppState.currentState;

// Jest reports timeouts without stopping the test. Let its act and finally blocks finish before teardown.
let endingTest = false;
let runningTest: Promise<unknown> | void;
function test(name: string, run: () => Promise<unknown> | void, timeout?: number) {
  jestTest(name, () => {
    endingTest = false;
    runningTest = run();
    return runningTest;
  }, timeout);
}
test.each = bindEach(test) as typeof jestTest.each;
afterEach(async () => {
  endingTest = true;
  await Promise.allSettled([runningTest]);
});

beforeEach(() => {
  jest.mocked(authenticatedRequest).mockClear();
  setLocaleOverride('en');
  mockNavigate.mockClear();
  jest.mocked(useFocusEffect).mockClear();
  // restoreAllMocks keeps this preset mock's calls, so lifecycle events would wake every earlier test's listeners.
  jest.mocked(AppState.addEventListener).mockClear();
  failCompletion = false;
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  servedPlan = plan;
  // An upsert returns the same ID for the same set only. Shared IDs collapse distinct
  // confirmed rows in the offline overlay and make real progress impossible to assert.
  const logIds = new Map<string, string>();
  useSessionStore.setState({ user: { id: studentId, phone: '', role: 'coached_student', created_at: plan.created_at } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/plans')) return { plans: [servedPlan] } as never;
    if (path === `/plans/${plan.id}`) return servedPlan as never;
    if (path === '/exercises') return { exercises: [] } as never;
    if (path.endsWith('/onboarding')) return null as never;
    if (path.endsWith('/feedback')) return { items: [] } as never;
    if (path === '/sets/log') {
      const row = options?.body as { plan_exercise_id?: string; exercise_id?: string; logged_date?: string; set_index: number };
      const key = (row.plan_exercise_id ?? row.exercise_id + ':' + row.logged_date) + ':' + row.set_index;
      if (!logIds.has(key)) logIds.set(key, '90000000-0000-4000-8000-' + String(logIds.size).padStart(12, '0'));
      return { id: logIds.get(key), logged_at: new Date().toISOString() } as never;
    }
    if (path.endsWith('/weight-suggestions')) return { suggestions: [] } as never;
    if (path.includes('/sets')) return { logs: [] } as never;
    if (path.endsWith('/complete')) {
      if (failCompletion) throw new Error('Offline');
      const completed_at = new Date().toISOString();
      servedPlan = { ...servedPlan, days: servedPlan.days.map(day => path.includes(day.id) ? { ...day, completed_at } : day) };
      return { id: 'completion', plan_day_id: plan.days[0].id, student_id: studentId, source: 'manual', completed_at, ...(options?.body ?? {}) as object } as never;
    }
    if (path === '/bind-requests/mine') return { bind_request: null } as never;
    if (path.includes('/readiness')) return { checkin: null } as never;
    throw new Error(`Unexpected request: ${path}`);
  });
});

// The polling deadline must still expire when a test freezes the countdown clock.
const realNow = Date.now;
const waitForWorkout = async (ready: () => boolean) => {
  const deadline = realNow() + 2000;
  while (!ready()) {
    if (realNow() >= deadline) throw new Error('Workout did not reach expected state');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
};
const renderWorkout = async () => {
  if (endingTest) throw new Error('Test already ended');
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>); });
};
const mount = async () => {
  await renderWorkout();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
};
const expandExercise = async (id: string) => {
  const header = renderer.root.findAll(node => node.props.testID === `all-day-exercise-${id}` && node.props.onPress)[0];
  if (!header.props.accessibilityState.expanded) await act(async () => header.props.onPress());
};
const expandFirst = () => expandExercise(plan.days[0].exercises[0].id);
const tapFinish = async () => {
  await act(async () => renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress());
  if (renderer.root.findAllByProps({ testID: 'finish-confirmation' }).length) await press(t('training.finish.confirm'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 520)); });
};
const copy = () => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const press = async (label: string) => {
  if (endingTest) throw new Error('Test already ended');
  await act(async () => { renderer.root.findAll(node => node.props.onPress && node.props.accessibilityLabel === label)[0].props.onPress(); });
};
afterEach(async () => {
  act(() => renderer?.unmount());
  AppState.currentState = initialAppState;
  client.clear();
  useSessionStore.setState({ user: null });
  setLocaleOverride(null);
  jest.restoreAllMocks();
  jest.useRealTimers();
  await AsyncStorage.clear();
  resetVideoUploadStoreForTests();
});

test('the loaded workout has no readiness check-in label or sheet copy', async () => {
  // Show sheet keys verbatim so shared translations such as “Done” stay distinguishable.
  const i18n = jest.requireActual<typeof import('@/i18n')>('@/i18n');
  const translate = i18n.t;
  jest.spyOn(i18n, 't').mockImplementation((key, ...args) =>
    key.startsWith('student.readinessCheckinSheet.') ? key : translate(key, ...args));

  await mount();
  renderer.root.findByType(AllDayBody);
  const labels = renderer.root.findAll(node => typeof node.props.accessibilityLabel === 'string')
    .map(node => node.props.accessibilityLabel);
  expect([...labels, ...copy()].join('\n')).not.toMatch(/readiness/i);
});

test('107 the numbered result leads the set before weight, reps, effort and camera, including during editing', async () => {
  await mount(); await expandFirst();
  const id = plan.days[0].exercises[0].sets[0].id;
  const row = renderer.root.findAllByType(View).find(node => node.props.testID === `all-day-row-${id}`)!;
  const fields = () => row.findAll(node => node.type === VideoAttachmentControls ||
    ((node.type === FeedbackPressable || node.type === Text) && node.props.testID))
    .map(node => node.props.testID ?? 'camera');
  expect(fields()).toEqual([`all-day-result-${id}`, `all-day-weight-${id}`, `all-day-edit-reps-${id}`, `all-day-edit-effort-${id}`, 'camera']);
  const result = row.findAllByProps({ testID: `all-day-result-${id}` })[0];
  expect(result.findByType(Text).props.children).toBe(1);
  await press('Edit set 1');
  expect(fields()).toEqual([`all-day-result-${id}`, 'camera']);
  expect(row.findAllByProps({ testID: `all-day-result-${id}` })[0]).toBe(result);
});

test.each(['warmup', 'extra'] as const)('107 %s keeps a plain leading marker while editing and after dismissal', async kind => {
  setLocaleOverride('zh');
  await mount(); await expandFirst();
  const warmup = kind === 'warmup';
  await press(warmup ? t('training.warmup.add') : `＋ ${t('student.added.addSet')}`);
  const id = sheetRows().find(row => row.kind === kind)!.stableSetId;
  const expectMarker = () => {
    const row = renderer.root.findAllByType(View).find(node => node.props.testID === `all-day-row-${id}`)!;
    expect(row.findAllByProps({ testID: `all-day-result-${id}` })).toHaveLength(0);
    expect(row.findAllByType(Text)[0].props.children).toBe(warmup ? '热' : 2);
  };
  expectMarker();
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expectMarker();
});

test('107 expanded set targets leave the remaining width for weight', async () => {
  await mount(); await expandFirst();
  const id = plan.days[0].exercises[0].sets[0].id;
  const row = renderer.root.findAllByType(View).find(node => node.props.testID === `all-day-row-${id}`)!;
  const targets = row.findAllByType(FeedbackPressable).map(node => StyleSheet.flatten(node.props.style));
  expect(targets).toMatchObject([
    { width: 48, height: 48 }, { flex: 1, height: 48 }, { width: 52, height: 48 },
    { width: 64, height: 48 }, { width: 56, height: 52 },
  ]);
});

// Press through FeedbackPressable's disabled guard, including on read-only days.
const control = (testID: string) => renderer.root.find(node =>
  node.props.testID === testID && node.type !== FeedbackPressable && typeof node.props.onPress === 'function');
const pressControl = async (testID: string) => {
  await act(async () => { control(testID).props.onPress(); });
};

const recordHaptics = () => {
  const events: (Parameters<typeof Vibration.vibrate> | 'cancel')[] = [];
  jest.spyOn(Vibration, 'vibrate').mockImplementation((...args) => { events.push(args); });
  jest.spyOn(Vibration, 'cancel').mockImplementation(() => { events.push('cancel'); });
  return events;
};

const ring = () => renderer.root.findAll(node => node.props.testID === 'rest-ring' && node.props.onPress)[0];
const expectRest = (time: string) => {
  expect(ring().props.accessibilityLabel).toBe(t('training.restRing.expand'));
  expect(ring().props.accessibilityValue.text).toBe(time);
};
const expectIdle = () => expect(ring().props.accessibilityLabel).toBe(t('training.restRing.settings'));

// Drive the countdown interval explicitly while query callbacks and polling still run.
const installRestClock = () => jest.useFakeTimers({
  doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'],
});

const mountRestSets = async (type: string, rests: (number | null | Partial<PlanSet>)[]) => {
  AppState.currentState = 'active';
  const exercise = plan.days[0].exercises[0];
  const sets = rests.map((rest, index) => ({
    ...exercise.sets[0], id: exercise.sets[0].id.slice(0, -1) + index, set_number: index + 1,
    ...(rest !== null && typeof rest === 'object' ? rest : { rest_seconds: rest }),
  }));
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, is_main_lift: type === 'accessory', sets }] }] };
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/exercises') return { exercises: [{ id: exercise.exercise_id, name: 'Lift', name_en: 'Lift', exercise_type: type }] } as never;
    if (path === '/sets/log') {
      const index = (options?.body as { set_index: number }).set_index;
      return { id: `90000000-0000-4000-8000-00000000000${index}`, logged_at: new Date().toISOString() } as never;
    }
    return request(path, options);
  });
  await writeRestPreference(studentId, { main: 210, accessory: 90, vibration: true, sound: true });
  await AsyncStorage.setItem(`meetpr.rest-ring.intro.v1.${studentId}`, JSON.stringify({ settingsSeen: true }));
  await renderWorkout();
  await waitForWorkout(() => renderer.root.findAllByProps({ testID: 'all-day-exercise-' + exercise.id }).length > 0);
  await expandFirst();
  expectIdle();
  return sets.map(set => () => pressControl(`all-day-result-${set.id}`));
};

test.each<[string, number | null, string]>([
  ['main_lift', null, '3:30'],
  ['variation', null, '3:30'],
  ['accessory', null, '1:30'],
  ['accessory', 135, '2:15'],
  ['main_lift', 10, '0:10'],
])('107 checking %s with coach rest %s starts the checked set only', async (type, rest, time) => {
  installRestClock();
  const [check] = await mountRestSets(type, [rest, 75]);
  const events = recordHaptics();
  await check();
  expectRest(time);
  act(() => jest.advanceTimersByTime(200));
  expect(events).toEqual([[15]]);
});

test('107/129 zero-second auto rest sounds once without a second vibration', async () => {
  const [check] = await mountRestSets('main_lift', [0, 90]);
  const events = recordHaptics();
  const sound = jest.spyOn(restNotifications, 'playRestCompletionSound');
  await check();
  await waitForWorkout(() => ring()?.props.accessibilityLabel === t('student.restTimerOverlay.copy003'));
  expect(sound).toHaveBeenCalledTimes(1);
  expect(events).toEqual([[15]]);
  await pressControl('rest-ring');
  expectIdle();
  await pressControl('rest-ring');
  expect(copy()).toContain(t('training.restRing.settings'));
  expect(sound).toHaveBeenCalledTimes(1);
  expect(events).toEqual([[15]]);
});

test('107 a coach warmup never starts rest while working sets remain', async () => {
  const [warmup] = await mountRestSets('main_lift', [{ set_type: 'warmup', rest_seconds: 45 }, 120]);
  await warmup();
  expect(sheetRows()[0].status).toBe('complete');
  expectIdle();
});

test('107 a check saved before rest settings load uses the stored duration once ready', async () => {
  const { first, second } = serveTwoExercises();
  const lift = { ...first, sets: [{ ...first.sets[0], rest_seconds: null }] };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [lift, second] }] };
  const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(AsyncStorage.getItem).mockImplementation(async key => {
    if (key === `meetpr.rest-timer.v3.${studentId}`) {
      await blocked;
      return JSON.stringify({ main: 240, accessory: 90, sound: false, vibration: true });
    }
    return read(key);
  });
  try {
    await mount(); await expandFirst();
    await pressControl(`all-day-result-${first.sets[0].id}`);
    expect(sheetRows()[0].status).toBe('complete');
    await act(async () => release());
    expectRest('4:00');
  } finally {
    jest.mocked(AsyncStorage.getItem).mockImplementation(read);
  }
});

test('107 offline check waits for local storage and starts without a server write', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  const [check] = await mountRestSets('main_lift', [60, null]);
  await act(async () => {
    network.mock.calls.forEach(([listener]) => listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]));
  });
  let release!: () => void;
  jest.mocked(AsyncStorage.setItem).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  const events = recordHaptics();
  await check();
  expectIdle();
  expect(events).toEqual([]);
  await act(async () => release());
  expectRest('1:00');
  expect(events).toEqual([[15]]);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === '/sets/log')).toBe(false);
});

const switchStudentDuringSave = async (check: () => Promise<void>) => {
  let release!: () => void;
  jest.mocked(AsyncStorage.setItem).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  await check();
  const other = '10000000-0000-4000-8000-000000000001';
  await act(async () => {
    useSessionStore.setState({ user: { ...useSessionStore.getState().user!, id: other } });
  });
  await waitForWorkout(() => ring()?.props.accessibilityLabel === t('training.restRing.settings'));
  return () => act(async () => release());
};

test('107 a late save cannot start rest for a different signed-in student', async () => {
  const [check] = await mountRestSets('main_lift', [60, null]);
  const finishSave = await switchStudentDuringSave(check);
  await finishSave();
  expectIdle();
});

test('107 a late last check cannot stop another student’s checked set rest', async () => {
  const [first, last] = await mountRestSets('main_lift', [60, 90]);
  await first();
  const finishSave = await switchStudentDuringSave(last);
  try {
    // The old save holds the serial queue. Deliver the new student's saved-check
    // signal directly so the old completion arrives while their rest is running.
    const timer: RestTimerHandle = renderer.root.findByType(RestTimer).props.ref.current;
    const row = sheetRows()[0];
    act(() => timer.startForSet({ exerciseName: 'Lift', accessory: false, prescribed: row.planSet.rest_seconds }, row.stableSetId));
    expectRest('1:00');
  } finally {
    await finishSave();
  }
  expectRest('1:00');
});

test('107 the next check uses the new duration saved from the ring', async () => {
  const [check] = await mountRestSets('variation', [null, null]);
  await pressControl('rest-ring');
  const main = renderer.root.findAll(node => node.props.accessibilityRole === 'adjustable' && node.props.accessibilityValue.now === 210)[0];
  await act(async () => main.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
  await pressControl('rest-settings-dismiss');
  await check();
  expectRest('3:45');
});

test('107 another set restarts from full duration and only clearing its own result stops it', async () => {
  installRestClock();
  const [first, second] = await mountRestSets('main_lift', [45, 105, null]);
  const events = recordHaptics();
  await first();
  expectRest('0:45');
  act(() => jest.advanceTimersByTime(1_000));
  expectRest('0:44');
  await second();
  expectRest('1:45');
  expect(events.splice(0)).toEqual([[15], [15]]);
  await first();
  expect(sheetRows()[0].status).toBe('failed');
  await first();
  expect(sheetRows()[0].status).toBe('pending');
  expectRest('1:45');
  await second();
  expectRest('1:45');
  expect(events.splice(0)).toEqual([[[0, 20, 25, 20]], [[0, 20, 25, 20]]]);
  await second();
  expectIdle();
  expect(events).toEqual([]);
});

test('107/129 auto rest follows each top and back-off set, then standby displays the last checked duration', async () => {
  const backoff = {
    set_type: 'backoff', load_mode: 'free_weight', top_set_drop_kg: '10', target_value: null, rest_seconds: 90,
  } as const;
  const [checkTop, checkBackoff] = await mountRestSets('main_lift', [240, backoff, backoff]);
  await checkTop();
  expectRest('4:00');
  expect(sheetRows()[1].weightText).toBe('70');
  await checkBackoff();
  expectRest('1:30');
  await pressControl('rest-ring');
  await press(t('training.restRing.end'));
  expectIdle();
  expect(ring().props.accessibilityValue.text).toBe('1:30');
});

test('107 clearing a failed result after ending rest allows a fresh check to restart it', async () => {
  const [check] = await mountRestSets('accessory', [60, null]);
  await check();
  await check();
  await pressControl('rest-ring');
  await press(t('training.restRing.end'));
  expectIdle();
  await check();
  expectIdle();
  await check();
  expectRest('1:00');
});

test('107 the last check closes the previous rest and stays idle after the reward', async () => {
  const [first, last] = await mountRestSets('main_lift', [45, 105]);
  await first();
  expectRest('0:45');
  await last();
  await waitForWorkout(() => renderer.root.findAllByType(WorkoutCompletionFlowView).length > 0);
  const reward = renderer.root.findByType(WorkoutCompletionFlowView);
  await act(async () => reward.props.onFinish({ goal: '', achieved: '', improve: '' }));
  expectIdle();
});

test('107/135 #11 filling an open prescription today starts rest if another exercise is still open', async () => {
  const { first } = serveTwoExercises();
  servedPlan = { ...servedPlan, days: [{ ...servedPlan.days[0], completed_at: new Date().toISOString() }] };
  await mount(); await expandFirst();
  await pressControl(`all-day-result-${first.sets[0].id}`);
  expect(sheetRows()[0].status).toBe('complete');
  expectRest('2:00');
});

test('107 result cycles through complete, failed and pending with light, warning and silent feedback', async () => {
  const exercise = plan.days[0].exercises[0];
  const second = { ...exercise.sets[0], id: '70000000-0000-4000-8000-000000000001', set_number: 2 };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [...exercise.sets, second] }] }] };
  await mount(); await expandFirst();
  const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {}).mockClear();
  const result = `all-day-result-${exercise.sets[0].id}`;
  const feedback = [];
  for (const status of ['complete', 'failed', 'pending']) {
    await pressControl(result);
    expect(sheetRows()[0].status).toBe(status);
    feedback.push(vibrate.mock.calls);
    vibrate.mockClear();
  }
  expect(feedback).toEqual([[[15]], [[[0, 20, 25, 20]]], []]);
});

const serveTwoExercises = () => {
  const first = plan.days[0].exercises[0];
  const second = { ...first, id: '50000000-0000-4000-8000-000000000001', sort_order: 1,
    sets: [{ ...first.sets[0], id: '70000000-0000-4000-8000-000000000001', plan_exercise_id: '50000000-0000-4000-8000-000000000001' }] };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [first, second] }] };
  return { first, second };
};

test('107 exercise check vibrates once on completion and stays silent on reopening', async () => {
  const { first } = serveTwoExercises();
  await mount();
  const check = `all-day-check-${first.id}`;
  const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {}).mockClear();
  await pressControl(check);
  expect(control(check).props.accessibilityState.checked).toBe(true);
  expectIdle();
  expect(vibrate.mock.calls).toEqual([[15]]);
  vibrate.mockClear();
  await pressControl(check);
  expect(control(check).props.accessibilityState.checked).toBe(true);
  expect(vibrate).not.toHaveBeenCalled();
});

test.each(['result', 'check'])('107 a rejected local save leaves the %s silent', async target => {
  serveTwoExercises();
  await mount(); await expandFirst();
  const exercise = plan.days[0].exercises[0];
  const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {}).mockClear();
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Storage unavailable'));
  await pressControl(target === 'result' ? `all-day-result-${exercise.sets[0].id}` : `all-day-check-${exercise.id}`);
  expect(Alert.alert).toHaveBeenCalled();
  expect(vibrate).not.toHaveBeenCalled();
  expectIdle();
});

test('107 tapping a row edits in place and checking an exercise collapses its rows', async () => {
  await mount();
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  await press('Complete exercise');
  expect(renderer.root.findAll(node => node.props.accessibilityLabel === 'Edit set 1')).toHaveLength(0);
  expect(copy()).toContain('1×5');
  expect(copy()).toContain('80');
  await press('Expand exercise');
  expect(renderer.root.findAll(node => node.props.accessibilityLabel === 'Edit set 1').length).toBeGreaterThan(0);
});

test('121 tap and confirm fills untouched prescriptions in the completion transaction', async () => {
  await mount();
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  await tapFinish();
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/complete'))?.[1]?.body)
    .toEqual({ fill_remaining: true });
  expect(sheetRows()[0].status).toBe('complete');
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
});

const serveRpeHistory = () => {
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...plan.days[0].exercises[0],
    sets: [{ ...plan.days[0].exercises[0].sets[0], intensity_mode: 'rpe', target_value: '8' }],
  }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.endsWith('/weight-suggestions') ? contract.suggestionsResponse as never : original(path, options));
};

test('history prefill disabled: matching cached/server history leaves RPE-only weight empty and completion saves null', async () => {
  serveRpeHistory();
  client.setQueryData(['weight-suggestions', studentId, plan.days[0].id], contract.suggestionsResponse);
  await mount();
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('');
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0])
    .toMatchObject({ weightText: '', repsText: '5', rpeText: '8' });
  await tapFinish();
  expect(sheetRows()[0].sourceLog).toMatchObject({ weight_kg: null, reps: 5, rpe: '8', filled_by: 'hold' });
});

test('history prefill disabled: opening, switching days and refreshing never request weight suggestions', async () => {
  serveRpeHistory();
  const later = { ...servedPlan.days[0], id: '40000000-0000-4000-8000-000000000002', day_of_week: 3 };
  servedPlan = { ...servedPlan, days: [...servedPlan.days, later] };
  const suggestionCalls = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/weight-suggestions'));
  await mount();
  expect(suggestionCalls()).toHaveLength(0);
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(later.id));
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(later.id);
  expect(suggestionCalls()).toHaveLength(0);
  await act(async () => client.invalidateQueries({ queryKey: ['weight-suggestions'] }));
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(plan.days[0].id));
  expect(suggestionCalls()).toHaveLength(0);
});

test('history prefill enabled: requesting matching history restores the original RPE-only prefill', async () => {
  jest.replaceProperty(trainingConstants, 'HISTORY_WEIGHT_PREFILL_ENABLED', true);
  serveRpeHistory();
  await mount();
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/weight-suggestions'))).toHaveLength(1);
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0])
    .toMatchObject({ weightText: '92.5', repsText: '5', rpeText: '8' });
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('92.5');
});

test('acceptance 16: W2 can be edited, checked and completed while W1 remains unsettled', async () => {
  const dayId = '40000000-0000-4000-8000-000000000002';
  const exerciseId = '50000000-0000-4000-8000-000000000002';
  const later = { ...plan.days[0], id: dayId, week_number: 2, exercises: [{
    ...plan.days[0].exercises[0], id: exerciseId, plan_day_id: dayId,
    sets: [{ ...plan.days[0].exercises[0].sets[0], id: '70000000-0000-4000-8000-000000000002', plan_exercise_id: exerciseId }],
  }] };
  servedPlan = { ...plan, days: [...plan.days, later] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/bind-requests/mine') return { bind_request: { status: 'accepted', coach_id: 'coach' } } as never;
    if (path === `/plans/days/${dayId}/complete`) {
      const completed_at = new Date().toISOString();
      servedPlan = { ...servedPlan, days: servedPlan.days.map(day => day.id === dayId ? { ...day, completed_at } : day) };
      return { id: 'completion', plan_day_id: dayId, student_id: studentId, source: 'manual', completed_at } as never;
    }
    return original(path, options);
  });
  await mount();
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(plan.days[0].id);
  await press('Next week');
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  await expandExercise(exerciseId);
  expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(1);
  expect(renderer.root.findByType(VideoAttachmentControls).props.editable).toBe(true);
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('85'));
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log').at(-1)?.[1]?.body)
    .toMatchObject({ plan_exercise_id: exerciseId, weight_kg: '85' });
  const pressText = async (label: string) => {
    await act(async () => renderer.root.findAll(node => node.props.onPress && node.findAllByType(Text).some(text => text.props.children === label))[0].props.onPress());
  };
  await pressText(t('student.added.addSet'));
  expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(2);
  await pressText(t('student.added.addExercise'));
  expect(renderer.root.findAllByType(ExercisePicker)).toHaveLength(1);
  await act(async () => renderer.root.findByType(ExercisePicker).props.onClose());
  await act(async () => renderer.root.findAll(node => node.props.onPress && String(node.props.accessibilityLabel).startsWith('Message coach ·'))[0].props.onPress());
  expect(renderer.root.findByType(ExerciseNoteSheet).props.reference.plan_day_id).toBe(dayId);
  await act(async () => renderer.root.findByType(ExerciseNoteSheet).props.onClose());
  await press('Complete exercise');
  expect(renderer.root.findAllByProps({ testID: `all-day-check-${exerciseId}` })[0].props.accessibilityState.checked).toBe(true);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  const strip = renderer.root.findByType(TrainingWeekStrip).props.strip;
  expect(strip.selectedDay).toMatchObject({ id: dayId, completed_at: expect.any(String) });
  expect(strip.todayDay.id).toBe(plan.days[0].id);
  expect(servedPlan.days[0].completed_at).toBeUndefined();
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  expect(Alert.alert).not.toHaveBeenCalled();
  await act(async () => renderer.unmount());
  await mount();
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(plan.days[0].id);
  await act(async () => renderer.update(<CoachDayDetailView
    day={{ date: new Date(), planDay: servedPlan.days[1], logs: [] }} planDays={servedPlan.days}
    exerciseName={() => 'Squat'} onClose={() => {}} />));
  expect(copy()).toContain(`W2D1 · ${t('coach.detail.completed')}`);
});

test.each<[number, number, boolean]>([[1, 1, true], [2, 6, true], [2, 8, false]])(
  'settled W%s remains read-only with a %s-day-old completion (undo %s)', async (week, age, undo) => {
    const completed_at = new Date(Date.now() - age * 86_400_000).toISOString();
    const settled = { ...plan.days[0], week_number: week, completed_at };
    const open = { ...plan.days[0], id: '40000000-0000-4000-8000-000000000001', week_number: 2, day_of_week: 4, exercises: [] };
    servedPlan = { ...plan, days: [settled, open] };
    serveBenchLogs([{ logged_date: gymDayToday(new Date(completed_at)) }]);
    await mount();
    await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(settled.id));
    await expandFirst();
    expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(0);
    expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(0);
    expect(renderer.root.findAll(node => node.props.onPress && node.props.accessibilityRole === 'checkbox')).toHaveLength(0);
    const exercise = settled.exercises[0];
    const result = `all-day-result-${exercise.sets[0].id}`;
    const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {}).mockClear();
    expect(renderer.root.findAllByProps({ testID: `all-day-check-${exercise.id}` })).toHaveLength(0);
    expect(control(result).props.disabled).toBe(true);
    await pressControl(result);
    expect(vibrate).not.toHaveBeenCalled();
    expect(renderer.root.findAll(node => node.props.onPress && node.props.accessibilityLabel === 'Edit set 1').every(node => node.props.disabled)).toBe(true);
    expect(renderer.root.findAll(node => node.props.onAccessibilityAction && node.props.accessibilityActions?.length)).toHaveLength(0);
    expect(copy()).not.toContain(t('student.added.addSet'));
    expect(copy()).not.toContain(t('student.added.addExercise'));
    expect(copy().includes(t('training.finish.undo'))).toBe(undo);
    const dock = renderer.root.findAllByProps({ testID: 'workout-completion-dock' })[0];
    expect(dock).toBeDefined();
    expect(dock.findAllByType(DayCompletionBanner)).toHaveLength(1);
    expect(dock.findAllByType(Text).some(node => node.props.children === t('training.finish.undo'))).toBe(undo);
    const scroll = renderer.root.findAllByType(ScrollView)[0];
    expect(scroll.findAllByProps({ testID: 'training.completedDay' })).toHaveLength(0);
    expect(scroll.findAllByType(DayCompletionBanner)).toHaveLength(0);
    expect(scroll.findAllByProps({ accessibilityLabel: t('student.todayWorkoutScreen.copy023') })).toHaveLength(0);
    expect(jest.mocked(authenticatedRequest).mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  },
);


test('107 row fields remain reachable while the keypad is open and only the edited row changes', async () => {
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...plan.days[0].exercises[0], sets: [plan.days[0].exercises[0].sets[0], { ...plan.days[0].exercises[0].sets[0], id: '70000000-0000-4000-8000-000000000001', set_number: 2 }] }] }] };
  await mount(); await expandFirst(); await press('Edit set 1');
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
  await press('reps');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('4'));
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(copy().some(text => text.includes('4/5'))).toBe(true);
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log');
  expect(writes.at(-1)?.[1]?.body).toMatchObject({ set_index: 0, weight_kg: '80', reps: 4, rpe: null });
  expect(writes.some(([, options]) => (options?.body as { set_index: number }).set_index === 1)).toBe(false);
});

test.each(['cancel', 'unmount', 'switch'])('late note delivery after %s does not close the current editor', async mode => {
  let finish!: () => void;
  jest.spyOn(noteOutbox, 'enqueueExerciseNote').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const reference = ExerciseRefSchema.parse(contract.exerciseRef);
  const close = jest.fn();
  const sheet = (exerciseId: string) => <ExerciseNoteSheet studentId={studentId} coachId="coach" reference={{ ...reference, exercise_id: exerciseId }} onClose={close} />;
  await act(async () => { renderer = create(sheet('a')); });
  await act(async () => renderer.root.findByType(TextInput).props.onChangeText('First draft'));
  await act(async () => renderer.root.findAll(node => node.props.label === t('training.allDay.send') && node.props.onPress)[0].props.onPress());
  if (mode === 'cancel') await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  if (mode === 'unmount') await act(async () => renderer.update(<></>));
  if (mode === 'switch') {
    await act(async () => renderer.update(sheet('b')));
    expect(renderer.root.findByType(TextInput).props.editable).toBe(true);
    await act(async () => renderer.root.findByType(TextInput).props.onChangeText('New draft'));
  }
  await act(async () => finish());
  expect(close).toHaveBeenCalledTimes(mode === 'cancel' ? 1 : 0);
  if (mode === 'switch') expect(renderer.root.findByType(TextInput).props.value).toBe('New draft');
});

test('107 exercise note queues offline and retries canonical text plus exercise_ref without set_ref or video', async () => {
  const coachId = '80000000-0000-4000-8000-000000000000';
  const conversationId = '20000000-0000-4000-8000-000000000000';
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let online = false;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/bind-requests/mine') return { bind_request: { status: 'accepted', coach_id: coachId } } as never;
    if (path === '/conversations') {
      if (!online && options?.method === 'POST') throw new Error('Offline');
      return options?.method === 'POST' ? { conversation: { id: conversationId, other_party: { id: coachId, display_name: 'Coach' } } } as never : { conversations: [] } as never;
    }
    if (path.endsWith('/messages')) return { message: { id: '90000000-0000-4000-8000-000000000000' } } as never;
    return original(path, options);
  });
  await mount();
  await expandFirst();
  const note = renderer.root.findAll(node => node.props.onPress && String(node.props.accessibilityLabel).startsWith('Message coach ·'))[0];
  await act(async () => note.props.onPress());
  await act(async () => renderer.root.findByType(TextInput).props.onChangeText('Check my pause, please.'));
  await act(async () => renderer.root.findAll(node => node.props.onPress && node.props.label === 'Send')[0].props.onPress());
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(useExerciseNoteOutbox.getState().notes).toHaveLength(1);
  const queued = useExerciseNoteOutbox.getState().notes[0];
  expect(queued.body).toMatch(/^\[Exercise note\] .+ · \d+\/\d+\nCheck my pause, please\.$/);
  expect(JSON.parse((await AsyncStorage.getItem(`chat.exercise-notes.v1.${studentId}`))!)[0].clientID).toBe(queued.clientID);
  online = true;
  await act(async () => flushExerciseNotes(studentId));
  const body = jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/messages'))?.[1]?.body;
  expect(body).toMatchObject({ kind: 'text', body: queued.body, exercise_ref: { v: 1, exercise_id: plan.days[0].exercises[0].exercise_id } });
  expect(body).not.toHaveProperty('set_ref'); expect(body).not.toHaveProperty('video_id');
  expect(useExerciseNoteOutbox.getState().notes).toHaveLength(0);
  expect(ChatMessageSchema.parse({ id: contract.nullLog.id, conversation_id: conversationId, seq: 1, sender_id: studentId, kind: 'text', client_id: queued.clientID, body: queued.body, created_at: contract.nullLog.logged_at, exercise_ref: contract.exerciseRef }).exercise_ref).toEqual(contract.exerciseRef);
});


test('changing the selected day closes the old row editor', async () => {
  const second = { ...plan.days[0], id: '40000000-0000-4000-8000-000000000004', day_of_week: 4 };
  servedPlan = { ...plan, days: [...plan.days, second] };
  await mount(); await expandFirst(); await press('Edit set 1');
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(second.id));
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

test('switching accounts drains the new outbox while the previous account request is pending', async () => {
  const otherId = '10000000-0000-4000-8000-000000000001';
  const pending = (id: string) => ({ studentId: id, coachId: '80000000-0000-4000-8000-000000000000', clientID: id, body: '[Exercise note] Squat · 11/10\nHelp', exerciseRef: contract.exerciseRef, createdAt: plan.created_at });
  await AsyncStorage.setItem(`chat.exercise-notes.v1.${studentId}`, JSON.stringify([pending(studentId)]));
  await AsyncStorage.setItem(`chat.exercise-notes.v1.${otherId}`, JSON.stringify([pending(otherId)]));
  let release!: (value: never) => void;
  const held = new Promise<never>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path) => {
    if (path === '/conversations') {
      if (useSessionStore.getState().user?.id === studentId) return held;
      return { conversation: { id: '20000000-0000-4000-8000-000000000001' } } as never;
    }
    return { message: { id: 'sent' } } as never;
  });
  const first = flushExerciseNotes(studentId);
  await new Promise(resolve => setTimeout(resolve, 10));
  useSessionStore.setState({ user: { id: otherId, phone: '', role: 'coached_student', created_at: plan.created_at } });
  const second = flushExerciseNotes(otherId);
  await new Promise(resolve => setTimeout(resolve, 10));
  const sentBeforeRelease = jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === '/conversations/20000000-0000-4000-8000-000000000001/messages');
  release({ conversation: { id: '20000000-0000-4000-8000-000000000000' } } as never);
  await Promise.all([first, second]);
  expect(sentBeforeRelease).toBe(true);
  expect(JSON.parse((await AsyncStorage.getItem(`chat.exercise-notes.v1.${otherId}`))!)).toEqual([]);
  expect(JSON.parse((await AsyncStorage.getItem(`chat.exercise-notes.v1.${studentId}`))!)).toHaveLength(1);
});


test('exercise note wire body preserves the original student text after the canonical header', async () => {
  const body = '[Exercise note] Squat · 11/10\n  My original text  \n';
  jest.mocked(authenticatedRequest).mockResolvedValueOnce({ message: {} } as never);
  await chatRepository.sendExerciseNote('20000000-0000-4000-8000-000000000000', { body, clientID: 'note', exerciseRef: ExerciseRefSchema.parse(contract.exerciseRef) });
  expect(jest.mocked(authenticatedRequest).mock.calls.at(-1)?.[1]?.body).toMatchObject({ body });
});


test('single expanded exercise, repeated name indentation, manual collapse and check reset do not conflate viewing with saving', async () => {
  const first = plan.days[0].exercises[0];
  const second = { ...first, id: '50000000-0000-4000-8000-000000000001', sort_order: 1,
    sets: first.sets.map(s => ({ ...s, id: '70000000-0000-4000-8000-000000000001', plan_exercise_id: '50000000-0000-4000-8000-000000000001' })) };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [first, second] }] };
  await mount();
  const row = (id: string) => renderer.root.findAll(node => node.props.testID === `all-day-exercise-${id}` && node.props.onPress)[0];
  const isExpanded = (id: string) => row(id).props.accessibilityState.expanded;
  expect(isExpanded(first.id)).toBe(true); expect(isExpanded(second.id)).toBe(false);
  expect(renderer.root.findAll(node => node.type === Text && node.props.testID === `all-day-name-${second.id}`)).toHaveLength(0);
  await act(async () => row(second.id).props.onPress());
  expect(isExpanded(first.id)).toBe(false); expect(isExpanded(second.id)).toBe(true);
  await press('Edit set 1');
  await act(async () => row(first.id).props.onPress());
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
  await act(async () => row(first.id).props.onPress());
  expect(isExpanded(first.id)).toBe(false); expect(isExpanded(second.id)).toBe(false);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')).toHaveLength(0);
  // Checking the last collapsed exercise wraps back to the first unfinished one.
  await act(async () => renderer.root.findAll(node => node.props.testID === `all-day-check-${second.id}` && node.props.onPress)[0].props.onPress());
  expect(isExpanded(first.id)).toBe(true); expect(isExpanded(second.id)).toBe(false);
  await act(async () => row(second.id).props.onPress());
  expect(isExpanded(second.id)).toBe(true);
  expect(renderer.root.findAll(node => node.props.testID === `all-day-check-${second.id}`)[0].props.accessibilityState.checked).toBe(true);
});


test('acceptance 14: free weight, RPE without history, and an empty added exercise finish without input', async () => {
  const first = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...first, sets: [
    { ...first.sets[0], load_mode: 'free_weight' },
    { ...first.sets[0], id: '70000000-0000-4000-8000-000000000001', set_number: 2, load_mode: 'rpe', target_rpe: '8' },
  ] }] }] };
  await mount();
  await act(async () => renderer.root.findByType(AllDayBody).props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onConfirm(['60000000-0000-4000-8000-000000000009']));
  expect(copy()).not.toContain('Weight kg · Required');
  await tapFinish();
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log').map(([, options]) => options?.body);
  expect(writes).toHaveLength(0);
  expect(sheetRows().map(row => row.sourceLog?.weight_kg)).toEqual([null, null]);
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(Alert.alert).not.toHaveBeenCalled();
});

test('a day with no exercises can complete without an at-least-one-exercise gate', async () => {
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [] }] };
  await mount();
  await tapFinish();
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')).toHaveLength(0);
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
  expect(Alert.alert).not.toHaveBeenCalled();
});

test('lb summary, expanded rows and keypad use the same unit while saved weights remain kg', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.endsWith('/onboarding') ? { unit_preference: 'lb' } as never : original(path, options));
  await mount();
  expect(copy()).toContain('176.4');
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('176.4');
  expect(copy()).toContain('Weight lb');
  expect(renderer.root.findByType(NumberPad).props.contextText).toBe(' · Set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('220.5'));
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log').at(-1)?.[1]?.body)
    .toMatchObject({ weight_kg: '100' });
});

test('108 logging weight from the training strip updates today without leaving training', async () => {
  await writeDailyWeight(studentId, true);
  let records: { recorded_on: string; weight_kg: string }[] = [];
  jest.spyOn(bodyWeightsRepository, 'list').mockImplementation(async () => ({ records }));
  jest.spyOn(bodyWeightsRepository, 'saveToday').mockImplementation(async weight => {
    const record = { recorded_on: localDay(new Date()), weight_kg: weight };
    records = [record]; return { record, current_weight_kg: weight };
  });
  await mount();
  await press('Log weight');
  for (const key of ['7', '7', 'Decimal point', '4']) await press(key);
  await press('Done');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(copy()).toContain('77.4');
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(records).toEqual([{ recorded_on: localDay(new Date()), weight_kg: '77.40' }]);
});


test('completion moves the current highlight to the next exercise even when it has no rows', async () => {
  const first = plan.days[0].exercises[0];
  const second = { ...first, id: '50000000-0000-4000-8000-000000000001', sort_order: 1, sets: [] };
  // Keep the day unfinished so this tests the active bar, not the all-green completed day.
  const third = { ...first, id: 'third', sort_order: 2, sets: [{ ...first.sets[0], id: 'third-set', plan_exercise_id: 'third' }] };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [first, second, third] }] };
  await mount();
  const track = (id: string) => renderer.root.findByProps({ testID: `exercise-bar-${id}` }).props.style;
  const current = track(first.id).backgroundColor;
  expect(current).not.toBe(track(second.id).backgroundColor);
  await press('Complete exercise');
  expect(track(first.id).backgroundColor).not.toBe(current);
  expect(track(second.id).backgroundColor).toBe(current);
  expect(renderer.root.findAll(node => node.props.accessibilityLabel === 'Edit set 1')).toHaveLength(0);
});

test('134 each exercise has an independent 4dp track with a 22dp gap', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  expect(renderer.root.findByProps({ testID: 'all-day-exercises' }).props.style.gap).toBe(22);
  for (const id of [first.id, second.id]) {
    const bar = renderer.root.findByProps({ testID: `exercise-bar-${id}` });
    expect(bar.props.style).toMatchObject({ width: 4, borderRadius: 2 });
    expect(bar.props.accessible).toBe(false);
    expect(renderer.root.findAllByProps({ testID: `all-day-line-${id}` })).toHaveLength(0);
  }
});

test.each<[string, string | null, string]>([
  ['rpe', '8', 'RPE 8'], ['rpe', null, 'RPE —'],
  ['rir', '2', 'RIR 2'], ['rir', null, 'RIR —'],
])('expanded effort column identifies %s even when its value is %s', async (kind, value, expected) => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [{
    ...exercise.sets[0], load_mode: kind === 'rir' ? 'rir' : 'fixed_weight', rir_target: kind === 'rir' ? 2 : null,
    target_rpe: kind === 'rpe' ? value : null,
  }] }] }] };
  await mount();
  await expandFirst();
  if (value === null && kind === 'rir') {
    await press('Edit set 1');
    await press('rir');
    await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(''));
    await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  }
  expect(copy()).toContain(expected);
});

test.each<[Locale, number, string, 'bench' | 'deadlift' | undefined]>([
  ['zh', 23, '距比赛 23 天', undefined], ['zh', 0, '今天比赛', undefined],
  ['zh-Hant', 23, '距比賽 23 天', undefined], ['zh-Hant', 0, '今天比賽', undefined],
  ['en', 23, '23 days until meet', undefined], ['en', 0, 'Meet today', undefined],
  ['zh', 12, '距卧推赛 12 天', 'bench'], ['zh', 1, '距硬拉赛 1 天', 'deadlift'],
  ['zh-Hant', 12, '距臥推賽 12 天', 'bench'], ['zh-Hant', 1, '距硬舉賽 1 天', 'deadlift'],
  ['en', 12, 'Bench meet in 12 days', 'bench'], ['en', 1, 'Deadlift meet in 1 day', 'deadlift'],
  ['en', 0, 'Meet today', 'bench'],
])('meet strip displays the countdown in %s at day %s (%s)', async (locale, days, expected, event) => {
  setLocaleOverride(locale);
  const meet = new Date();
  meet.setDate(meet.getDate() + days);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.endsWith('/onboarding')
    ? { is_competing: true, competition_date: localDay(meet), competition_event: event } as never : original(path, options));
  jest.spyOn(bodyWeightsRepository, 'list').mockResolvedValue({ records: [] });
  await mount();
  expect(copy()).toContain(expected);
  await press(expected);
  expect(copy()).toContain(t('student.rn.meet.remove'));
  expect(copy().includes(t('meet.event'))).toBe(!!event);
  expect(mockNavigate).not.toHaveBeenCalled();
});


test('an open countdown editor stays dismissible after the meet day ends', async () => {
  const today = localDay(new Date());
  const profile = { ...buildDemoSeed(today).profile, competition_date: today };
  const editingChanged = jest.fn();
  const strip = (day: string) => <QueryClientProvider client={client}>
    <MeetWeightStrip studentId={studentId} today={day} profile={profile} onEditingChange={editingChanged} />
  </QueryClientProvider>;
  await act(async () => { renderer = create(strip(today)); });
  await press(t('student.weightStrip.meetToday'));
  expect(editingChanged).toHaveBeenLastCalledWith(true);
  await act(async () => renderer.update(strip(offsetDate(today, 1))));
  expect(copy()).not.toContain(t('student.weightStrip.meetToday'));
  expect(copy()).toContain(t('student.rn.meet.federation'));
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  expect(editingChanged).toHaveBeenLastCalledWith(false);
  expect(copy()).not.toContain(t('student.rn.meet.federation'));
});

test('the unbound empty state opens and cancels the meet editor in place', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.endsWith('/plans')
    ? { plans: [] } as never : original(path, options));
  await mount();
  const tapText = async (label: string) => {
    const button = renderer.root.findAll(node => typeof node.props.onPress === 'function'
      && node.findAllByType(Text).some(text => text.props.children === label))[0];
    await act(async () => button.props.onPress());
  };
  await tapText(t('student.firstRun.waiting.meet'));
  expect(copy()).toContain(t('student.rn.meet.federation'));
  await tapText(t('student.accountSecuritySheets.copy013'));
  expect(copy()).not.toContain(t('student.rn.meet.federation'));
  expect(copy()).toContain(t('student.firstRun.waiting.meet'));
  expect(mockNavigate).not.toHaveBeenCalled();
  await tapText(t('student.firstRun.waiting.profile'));
  expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/(student)/profile', params: { edit: 'basics' } });
});

test('empty switched effort returns to coach type, but entered RPE keeps its actual unit', async () => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [{
    ...exercise.sets[0], load_mode: 'rir', rir_target: 2,
  }] }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/exercises'
    ? { exercises: [{ id: exercise.exercise_id, name: 'Row', name_en: 'Row', exercise_type: 'accessory' }] } as never
    : original(path, options));
  await mount();
  await expandFirst();
  await press('Edit set 1');
  await act(async () => renderer.root.findAll(node => node.props.onPress && !node.props.disabled &&
    node.findAllByType(Text).some(text => text.props.children === 'RIR'))[0].props.onPress());
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rpe');
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(copy()).toContain('RIR —');
  await press('Edit set 1');
  await act(async () => renderer.root.findAll(node => node.props.onPress && !node.props.disabled &&
    node.findAllByType(Text).some(text => text.props.children === 'RIR'))[0].props.onPress());
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('8'));
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(copy()).toContain('RPE 8');
});

test('134 expanding a noncurrent exercise never adds a border or tint', async () => {
  const first = plan.days[0].exercises[0];
  const second = { ...first, id: '50000000-0000-4000-8000-000000000001', sort_order: 1, sets: [] };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [first, second] }] };
  await mount();
  const row = (id: string) => renderer.root.findByType(AllDayBody).findAll(node => node.props.testID === `all-day-exercise-${id}` && node.props.onPress)[0];
  await act(async () => row(second.id).props.onPress());
  for (const id of [first.id, second.id]) {
    expect(StyleSheet.flatten(row(id).parent!.props.style)?.borderWidth).toBeUndefined();
    expect(StyleSheet.flatten(row(id).parent!.props.style)?.backgroundColor).toBeUndefined();
  }
});

test.each(['expanded', 'collapsed'])('107-2 %s exercises show every line of the coach note', async mode => {
  const exercise = plan.days[0].exercises[0];
  const notes = 'Pause at the bottom.\nKeep your knees out.\nRest fully before the next set.';
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, notes }] }] };
  await mount();
  await expandFirst();
  if (mode === 'collapsed') await pressControl(`all-day-exercise-${exercise.id}`);
  expect(control(`all-day-exercise-${exercise.id}`).props.accessibilityState.expanded).toBe(mode === 'expanded');
  const block = () => renderer.root.findAll(node => node.props.testID === `all-day-note-${exercise.id}` && node.props.style)[0];
  const note = block().findAllByType(Text).find(node => node.props.children === notes)!;
  expect(note.props.numberOfLines).toBeUndefined();
  // Only an open exercise stands out. A folded one looks the same whether or not it is done.
  const ink = resolveColors('light');
  expect(StyleSheet.flatten(block().props.style).backgroundColor).toBe(mode === 'expanded' ? ink.coachNoteBase : undefined);
  expect(StyleSheet.flatten(note.props.style)).toMatchObject({ color: mode === 'expanded' ? ink.textPrimary : ink.textMuted, fontSize: 14 });
  await pressControl(`all-day-check-${exercise.id}`);
  expect(StyleSheet.flatten(block().props.style).backgroundColor).toBeUndefined();
  const done = block().findAllByType(Text).find(node => node.props.children === notes)!;
  expect(StyleSheet.flatten(done.props.style).color).toBe(ink.textMuted);
  // Opening a finished exercise again keeps the plain look.
  if (!control(`all-day-exercise-${exercise.id}`).props.accessibilityState.expanded) await pressControl(`all-day-exercise-${exercise.id}`);
  expect(StyleSheet.flatten(block().props.style).backgroundColor).toBeUndefined();
});

const squatTempo = {
  tempo: [{ seconds: 3, phase: '控制下降' }, { seconds: 1, phase: '底部暂停' }, { seconds: 0, phase: '站起' }],
  tempo_label: '3-1-0', tempo_text: '控制下降3秒，底部暂停1秒，站起',
};
const tempoRow = (id: string) => renderer.root.findAllByType(View).find(node => node.props.testID === 'all-day-tempo-' + id);
const tempoCopy = (id: string) => tempoRow(id)?.findAllByType(Text).map(node => node.props.children);
const squatDisplay = '控制下降3\u2060秒，底部暂停1\u2060秒，站起';

async function rewriteTempoSnapshot(log: ReturnType<typeof recordedSet>) {
  await updateSnapshotPlan(studentId, plan.id, saved => ({ ...saved, days: saved.days.map(day => ({ ...day, coach_date: '2026-09-07' })) }));
  const saved = await readWorkoutSnapshot(studentId);
  expect(saved?.logs).toEqual([{ ...log, is_warmup: false, plan_day_id: null }]);
  expect(saved?.plan.days[0].coach_date).toBe('2026-09-07');
  return saved?.plan.days[0].exercises;
}

function expectRecordedProgress(log: ReturnType<typeof recordedSet>, otherId: string) {
  const id = log.plan_exercise_id;
  expect(sheetRows()[0]).toMatchObject({ sourceLog: log, status: 'complete' });
  expect(control('all-day-check-' + id).props.accessibilityState.checked).toBe(true);
  expect(control('all-day-check-' + otherId).props.accessibilityState.checked).toBe(false);
  expect(control('all-day-exercise-' + id).props.accessibilityLabel).toContain('1 of 1');
  expect(exerciseFill(id).height).toBe('100%');
  expect(control('finish-workout').props.accessibilityLabel).toContain('1 of 2 sets done');
}

test('138 an offline legacy note appears once until fresh fields replace its first line', async () => {
  const { first, second } = serveTwoExercises();
  const day = plan.days[0], log = recordedSet(first);
  const notes = '底部别弹';
  const legacy = '节奏 3-1-0：控制下降3秒，底部暂停1秒，站起\n底部别弹';
  await saveWorkoutSnapshot(studentId, { ...plan, days: [{ ...day, exercises: [{ ...first, notes: legacy }, second] }] }, [log]);
  expect((await rewriteTempoSnapshot(log))?.[0]).toMatchObject({
    notes: legacy, tempo: null, tempo_label: null, tempo_text: null,
  });
  servedPlan = { ...plan, days: [{ ...day, exercises: [{ ...first, ...squatTempo, notes }, second] }] };
  let refresh!: () => void;
  const pending = new Promise<void>(resolve => { refresh = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/plans/' + plan.id || path.includes('/sets?')) await pending;
    if (path.includes('/sets?')) return { logs: [log] } as never;
    return request(path, options);
  });
  await mount();
  expectRecordedProgress(log, second.id);
  expect(copy().filter(text => text.includes('3-1-0'))).toEqual([legacy]);
  expect(tempoRow(first.id)).toBeUndefined();
  await act(async () => { refresh(); await new Promise(resolve => setTimeout(resolve, 40)); });
  expectRecordedProgress(log, second.id);
  expect(tempoCopy(first.id)?.join('')).toBe('3-1-0' + squatDisplay);
  expect(copy().filter(text => text.includes(notes) || text.includes('3-1-0'))).toEqual(['3-1-0', notes]);
});

test('138 mixed offline exercises survive a snapshot update and a repeated name keeps its own tempo', async () => {
  const { first, second } = serveTwoExercises();
  const log = recordedSet(first);
  const bad = { ...first, id: '50000000-0000-4000-8000-000000000002', sort_order: 2, sets: [],
    tempo: [{ seconds: 'bad' }], tempo_label: '2', tempo_text: '触胸暂停2秒' };
  const snapshot = { ...plan, days: [{ ...plan.days[0], exercises: [first, { ...second, ...squatTempo }, bad] }] };
  await AsyncStorage.setItem('training.workout-snapshot.v1.' + studentId, JSON.stringify({ plan: snapshot, logs: [log] }));
  expect(await rewriteTempoSnapshot(log)).toMatchObject([{ tempo_label: null }, squatTempo, { tempo: null, tempo_label: '2' }]);
  jest.mocked(authenticatedRequest).mockImplementation(() => new Promise<never>(() => {}));
  await mount();
  expectRecordedProgress(log, second.id);
  expect(tempoRow(first.id)).toBeUndefined();
  expect(renderer.root.findAllByProps({ testID: 'all-day-name-' + second.id })).toHaveLength(0);
  expect(tempoCopy(second.id)?.join('')).toBe('3-1-0' + squatDisplay);
  expect(tempoCopy(bad.id)).toEqual(['触胸暂停2\u2060秒']);
});

test('138 an added row never shows or announces tempo retained from a deleted plan exercise', async () => {
  setLocaleOverride('zh');
  const { first } = serveTwoExercises();
  servedPlan.days[0].exercises[0] = { ...first, ...squatTempo };
  await mount();
  const props = renderer.root.findByType(AllDayBody).props as React.ComponentProps<typeof AllDayBody>;
  const block = props.sheet.exercises[0];
  const added = { ...block, rows: [{ ...block.rows[0], kind: 'added' as const }] };
  await act(async () => renderer.update(<AllDayBody {...props} sheet={{ ...props.sheet, exercises: [added] }} />));
  expect(tempoRow(first.id)).toBeUndefined();
  expect(control('all-day-exercise-' + first.id).props.accessibilityLabel).not.toMatch(/节奏|控制下降|3 1 0/);
});

test('138 title reads name and progress, then tempo, then the folded note and keeps finished colors', async () => {
  setLocaleOverride('zh');
  const { first } = serveTwoExercises();
  servedPlan.days[0].exercises[0] = { ...first, ...squatTempo, notes: '底部别弹' };
  await mount();
  const header = 'all-day-exercise-' + first.id;
  const ink = resolveColors('light');
  const checkLook = (open: boolean) => {
    const [badge, ...words] = tempoRow(first.id)!.findAllByType(Text);
    expect(badge.props.style).toMatchObject({ color: open ? ink.textPrimary : ink.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] });
    expect(words.map(word => word.props.children).join('')).toBe(squatDisplay);
    for (const word of words) expect(word.props.style).toMatchObject({ color: open ? ink.textPrimary : ink.textMuted, fontSize: 13 });
  };
  checkLook(true);
  const name = renderer.root.findAllByProps({ testID: 'all-day-name-' + first.id })[0].props.children[0];
  const spoken = name + '，已完成 0 组，共 1 组. 节奏，控制下降3秒，底部暂停1秒，站起';
  expect(control(header).props.accessibilityLabel).toBe(spoken);
  await pressControl(header);
  checkLook(false);
  expect(control(header).props.accessibilityLabel).toBe(spoken + '. 教练备注：底部别弹');
  expect(control(header).findAllByType(Text).map(node => node.props.children).join(''))
    .toMatch(/0\/1.*3-1-0控制下降3\u2060秒，底部暂停1\u2060秒，站起教练底部别弹1×5/);
  await pressControl('all-day-check-' + first.id);
  await expandExercise(first.id);
  expect(control(header).props.accessibilityLabel).toContain('已完成 1 组');
  checkLook(false);
});

test.each<[Locale, string, string | null, string, string]>([
  ['en', '10', '膝下暂停10秒', '膝下暂停10\u2060秒', 'Tempo, 膝下暂停10秒'],
  ['zh', '2', null, '2 \u2060秒', '节奏 2'],
  ['en', '2', null, '2\u2060s', 'Tempo 2'],
  ['zh', '0', null, '0', '节奏 0'],
  ['en', '0', null, '0', 'Tempo 0'],
  ['zh', '3-1-0', null, '3-1-0', '节奏 3 1 0'],
  ['en', '5-0-0', null, '5-0-0', 'Tempo 5 0 0'],
])('138 %s tempo %s with %s fits in the badge alone', async (locale, tempo_label, tempo_text, badge, spoken) => {
  setLocaleOverride(locale);
  const { first } = serveTwoExercises();
  servedPlan.days[0].exercises[0] = { ...first, tempo_label, tempo_text };
  await mount();
  for (const expanded of [true, false]) {
    const header = 'all-day-exercise-' + first.id;
    expect(control(header).props.accessibilityState.expanded).toBe(expanded);
    expect(tempoCopy(first.id)).toEqual([badge]);
    expect(control(header).props.accessibilityLabel.endsWith('. ' + spoken)).toBe(true);
    if (expanded) await pressControl(header);
  }
});

test.each(['manual', 'backfill'] as const)('138 %s day wraps long instructions after commas and clears any catch-up check', async source => {
  const { first } = serveTwoExercises();
  const phrases = ['离地到膝盖3秒，', '膝下暂停1秒，', '快速锁定，', '控制下降3秒，', '落地停1秒'];
  servedPlan.days[0].exercises[0] = { ...first, tempo_label: '3-1-0-3-1', tempo_text: phrases.join('') };
  const old = pastWorkout(source);
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(false);
  await expandFirst();
  for (const expanded of [true, false]) {
    const header = renderer.root.findAllByType(FeedbackPressable).find(n => n.props.testID === 'all-day-exercise-' + first.id)!;
    expect(header.props.accessibilityState.expanded).toBe(expanded);
    const title = header.findByProps({ testID: 'all-day-title-' + first.id }).props.style;
    const row = tempoRow(first.id)!;
    const check = renderer.root.findAllByType(FeedbackPressable).find(n => n.props.testID === 'all-day-check-' + first.id);
    expect(Boolean(check)).toBe(source === 'manual');
    if (check) {
      expect(title.paddingRight).toBe(check.props.style.width);
      expect(header.props.style.paddingVertical + title.minHeight + header.props.style.gap + row.props.style.marginTop)
        .toBeGreaterThanOrEqual(check.props.style.height);
    } else {
      expect(title.paddingRight).toBe(0);
      expect(title.minHeight).toBeUndefined();
    }
    expect(tempoCopy(first.id)).toEqual(['3-1-0-3-1', '离地到膝盖3\u2060秒，', '膝下暂停1\u2060秒，', '快速锁定，', '控制下降3\u2060秒，', '落地停1\u2060秒']);
    expect(row.findAllByType(Text).every(node => node.props.numberOfLines == null)).toBe(true);
    expect(row.findAllByType(View).some(node => node.props.style?.flexWrap === 'wrap' && node.props.style?.flex === 1)).toBe(true);
    if (expanded) await pressControl('all-day-exercise-' + first.id);
  }
});

const longPhase = '保持背部紧张缓慢控制杠铃沿着小腿向下移动直到触地';
test.each([
  {
    tempo_label: '3-1-0', tempo_text: 'Controlled descent 3s, Pause at the bottom 1s, Stand up',
    display: ['3-1-0', 'Controlled descent 3\u2060s, ', 'Pause at the bottom 1\u2060s, ', 'Stand up'],
  },
  {
    tempo_label: '3-1', tempo_text: '收紧, 再下降3秒，停顿1秒',
    tempo: [{ seconds: 3, phase: '收紧, 再下降' }, { seconds: 1, phase: '停顿' }],
    display: ['3-1', '收紧, ', '再下降3\u2060秒，', '停顿1\u2060秒'],
  },
  {
    tempo_label: '10', tempo_text: longPhase + '10秒',
    tempo: [{ seconds: 10, phase: longPhase }], display: [longPhase + '10\u2060秒'],
  },
])('138 keeps all text and joins seconds only on screen for $tempo_text', async ({ display, ...fields }) => {
  const { first } = serveTwoExercises();
  servedPlan.days[0].exercises[0] = { ...first, ...fields };
  await mount();
  expect(tempoCopy(first.id)).toEqual(display);
  expect(tempoRow(first.id)!.findAllByType(Text).every(node => node.props.numberOfLines == null)).toBe(true);
  const spoken = control('all-day-exercise-' + first.id).props.accessibilityLabel;
  expect(spoken).toContain('Tempo, ' + fields.tempo_text);
  expect(spoken).not.toContain('\u2060');
});

test('138 without tempo the expanded title has no extra node or style', async () => {
  await mount();
  const id = plan.days[0].exercises[0].id;
  const header = control('all-day-exercise-' + id);
  const title = header.findByProps({ testID: 'all-day-title-' + id });
  expect(title.props.style).toEqual({ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, paddingRight: 48 });
  expect(header.props.children.filter(Boolean)).toHaveLength(1);
  await pressControl('all-day-exercise-' + id);
  expect(tempoRow(id)).toBeUndefined();
  expect(control('all-day-exercise-' + id).props.accessibilityLabel).not.toContain('Tempo');
});

test('134 a folded coach note starts below the check so tapping it cannot finish the exercise', async () => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, notes: 'Pause at the bottom.' }] }] };
  await mount();
  await expandFirst();
  await pressControl(`all-day-exercise-${exercise.id}`);
  const styleOf = (testID: string) => StyleSheet.flatten(renderer.root.findAll(node => node.props.testID === testID && node.props.style)[0].props.style);
  const header = styleOf(`all-day-exercise-${exercise.id}`);
  const top = header.paddingVertical + (styleOf(`all-day-title-${exercise.id}`).minHeight ?? 0) + header.gap + styleOf(`all-day-note-${exercise.id}`).marginVertical;
  expect(top).toBeGreaterThanOrEqual(styleOf(`all-day-check-${exercise.id}`).height);
});

test.each(['expanded', 'collapsed'])('134 a blank coach note leaves no badge on %s exercises', async mode => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, notes: ' \n ' }] }] };
  await mount();
  await expandFirst();
  if (mode === 'collapsed') await pressControl(`all-day-exercise-${exercise.id}`);
  expect(renderer.root.findAll(node => node.props.testID === `all-day-note-${exercise.id}`)).toHaveLength(0);
  expect(control(`all-day-exercise-${exercise.id}`).props.accessibilityLabel).not.toContain('Coach');
});


test('134 exercise progress uses a vertical gradient and the same count as the dock', async () => {
  const { first } = serveTwoExercises();
  await mount();
  const bar = () => renderer.root.findByProps({ testID: `exercise-bar-${first.id}` });
  // An Svg fill kept its first height on devices while the bar grew. Only the platform gradient follows it.
  expect(bar().findAllByType(LinearGradient)).toHaveLength(0);
  const { exerciseStart, exerciseEnd } = resolveColors('light');
  expect(exerciseFill(first.id)?.experimental_backgroundImage).toBe(`linear-gradient(to bottom, ${exerciseStart}, ${exerciseEnd})`);
  for (const count of [1, 1, 0]) {
    await pressControl(`all-day-result-${first.sets[0].id}`);
    expect(control('finish-workout').props.accessibilityLabel).toContain(`${count} of 2 sets done`);
    expect(control(`all-day-exercise-${first.id}`).props.accessibilityLabel).toContain(`${count} of 1 set done`);
  }
});

test('107-4 exercise note entry is icon-only with a 48dp touch target', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/bind-requests/mine'
    ? { bind_request: { status: 'accepted', coach_id: 'coach' } } as never : original(path, options));
  await mount();
  await expandFirst();
  const note = renderer.root.findByType(AllDayBody).findAll(node => node.props.onPress && String(node.props.accessibilityLabel).includes(' · '))[0];
  const icon = note.findByType(MaterialCommunityIcons);
  expect(icon.props.name).toBe('message-outline');
  expect(note.findAllByType(Text)).toEqual(icon.findAllByType(Text));
  expect(StyleSheet.flatten(note.props.style)).toMatchObject({ minWidth: 48, minHeight: 48 });
});

test.each<[Locale, string, string, string]>([
  ['zh', '给教练留言 · Squat', '这组感觉怎么样，或想问教练什么', '学员留言'],
  ['zh-Hant', '給教練留言 · Squat', '這組感覺怎麼樣，或想問教練什麼', '學員留言'],
  ['en', 'Message coach · Squat', 'How did this set feel, or what would you like to ask your coach?', 'Student note'],
])('107-4 centered note dialog and both chat cards use revised copy in %s', async (locale, title, placeholder, label) => {
  setLocaleOverride(locale);
  const reference = { ...ExerciseRefSchema.parse(contract.exerciseRef), exercise_name: 'Squat', day_date: '2026-11-10' };
  const close = jest.fn();
  await act(async () => { renderer = create(<ExerciseNoteSheet studentId={studentId} coachId="coach" reference={reference} onClose={close} />); });
  expect(copy()).toContain(title);
  expect(renderer.root.findByType(TextInput).props).toMatchObject({ placeholder, multiline: true });
  const backdrop = renderer.root.findByType(Modal).findAllByType(View).find(node => StyleSheet.flatten(node.props.style)?.flex === 1)!;
  expect(StyleSheet.flatten(backdrop.props.style).justifyContent).toBe('center');
  await act(async () => renderer.root.findAll(node => node.props.label === t('designSystem.action.cancel') && node.props.onPress)[0].props.onPress());
  expect(close).toHaveBeenCalledTimes(1);
  expect(useExerciseNoteOutbox.getState().notes).toHaveLength(0);
  for (const student of [true, false]) {
    await act(async () => renderer.update(<ChatExerciseNoteCard student={student} outgoing={student} message={{ sender_id: studentId, exercise_ref: reference, body: '[Exercise note] Squat · 11/10\nHelp with my pause' }} />));
    const card = renderer.root.findAllByType(View)[0];
    expect(StyleSheet.flatten(card.props.style)).toMatchObject({
      width: '88%', alignSelf: student ? 'flex-end' : 'flex-start',
    });
    expect(copy()).toContain(`11/10 · Squat · ${label}`);
    expect(copy()).toContain('Help with my pause');
  }
});


test('107-6 expanded percentage prescriptions place the original percent at each set row end', async () => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [{
    ...exercise.sets[0], load_mode: 'pct', pct_anchor: 'one_rm', target_pct: '60',
  }] }] }] };
  await mount();
  await expandFirst();
  const row = renderer.root.findAllByType(View).find(node => String(node.props.testID).startsWith('all-day-row-'))!;
  const percent = row.findAllByType(Text).find(node => node.props.children === '60%');
  expect(percent).toBeDefined();
  expect(StyleSheet.flatten(percent!.props.style)).toMatchObject({ fontSize: 11, color: '#4B5563' });
});


test('summary columns reserve missing load and use the same typography for RPE and weights', async () => {
  const weighted = plan.days[0].exercises[0];
  const intensity = { ...weighted, id: '50000000-0000-4000-8000-000000000002', sort_order: 1,
    sets: [{ ...weighted.sets[0], id: '70000000-0000-4000-8000-000000000002', load_mode: 'rpe' as const, target_rpe: '8', target_value: null }] };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [weighted, intensity] }] };
  await mount();
  await pressControl(`all-day-exercise-${weighted.id}`);
  const cell = (field: string, id: string) => renderer.root.findAllByType(Text).find(node => node.props.testID === `all-day-${field}-${id}-0`)!;
  expect(cell('load', intensity.id).findAllByType(Text).map(node => node.props.children).flat()).toContain('—');
  expect(cell('effort', intensity.id).props.children).toBe('RPE\u00a08');
  expect(cell('effort', weighted.id).props.children).toBe('RPE\u00a0—');
  const style = (field: string, id: string) => StyleSheet.flatten(cell(field, id).props.style);
  expect(style('effort', intensity.id)).toEqual({ ...style('load', weighted.id), color: '#9A4A06' });
  expect(style('effort', weighted.id).color).toBe('#9A4A06');
  expect(style('reps', weighted.id)).toEqual(style('load', weighted.id));
  const title = renderer.root.findAllByType(Text).find(node => node.props.testID === `all-day-name-${weighted.id}`)!;
  expect(style('load', weighted.id).fontSize).toBeLessThan(StyleSheet.flatten(title.props.style).fontSize);
});

test('tapping the resting effort value selects effort directly and inline fields remain reachable', async () => {
  await mount();
  await expandFirst();
  const effort = renderer.root.findAll(node => typeof node.props.testID === 'string' && node.props.testID.startsWith('all-day-edit-effort-') && node.props.onPress)[0];
  expect(effort).toBeDefined();
  await act(async () => effort.props.onPress());
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rpe');
  const inlineReps = renderer.root.findAll(node => node.props.accessibilityLabel === 'reps' && node.props.onPress)[0];
  await act(async () => inlineReps.props.onPress());
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  expect(renderer.root.findByType(NumberPad).findAllByType(View)[0].props.pointerEvents).toBe('box-none');
  const beforeHelp = renderer.root.findByType(NumberPad).props.initialValue;
  await press(t('training.explainer.rpe.help'));
  expect(copy()).toContain(t('training.explainer.rpe.title'));
  await press(t('training.explainer.close'));
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe(beforeHelp);
});

test.each<[string | null, string, string | null]>([
  [null, '9', null], ['8', '8', null], ['8', '9', 'RPE 8'],
])('effort comparison requires a concrete different target: %s → %s', async (target, actual, expected) => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [{
    ...exercise.sets[0], load_mode: 'fixed_weight', target_rpe: target,
  }] }] }] };
  await mount();
  await expandFirst();
  await press('Edit set 1');
  await press('rpe');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(actual));
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(copy()).toContain(`RPE ${actual}`);
  expect(copy()).not.toContain(t('training.allDay.original', ['—']));
  const original = t('training.allDay.original', ['RPE 8']);
  if (expected) {
    expect(copy()).toContain(original);
    const text = renderer.root.findAllByType(Text).find(node => node.props.children === original)!;
    expect(StyleSheet.flatten(text.props.style).fontSize).toBe(10);
  } else expect(copy()).not.toContain(original);
});

test('editing a set retains its camera control and supplies the edited values', async () => {
  await mount();
  await expandFirst();
  const camera = renderer.root.findByType(VideoAttachmentControls);
  const stableSetId = camera.props.stableSetId;
  await press('Edit set 1');
  expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(1);
  await press('rpe');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('9'));
  const editingCamera = renderer.root.findByType(VideoAttachmentControls);
  expect(editingCamera).toBe(camera);
  expect(editingCamera.props.stableSetId).toBe(stableSetId);
  expect(editingCamera.props.buildLogRequest()).toMatchObject({
    plan_exercise_id: plan.days[0].exercises[0].id, set_index: 0, rpe: '9',
  });
  await press(t('student.videoAttachmentV3Controls.copy001'));
  expect(Alert.alert).toHaveBeenCalled();
});

test('the first exercise starts expanded and checking each exercise expands the next one', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  const expanded = (id: string) => renderer.root.findAll(node => node.props.testID === `all-day-exercise-${id}` && node.props.onPress)[0].props.accessibilityState.expanded;
  const check = async (id: string) => {
    await act(async () => {
      renderer.root.findAll(node => node.props.testID === `all-day-check-${id}` && node.props.onPress)[0].props.onPress();
      await new Promise(resolve => setTimeout(resolve, 30));
    });
  };
  expect(expanded(first.id)).toBe(true); expect(expanded(second.id)).toBe(false);
  await pressControl(`all-day-exercise-${first.id}`);
  expect(expanded(first.id)).toBe(false); expect(expanded(second.id)).toBe(false);
  await expandFirst();
  expect(expanded(first.id)).toBe(true);
  await check(first.id);
  expect(expanded(first.id)).toBe(false); expect(expanded(second.id)).toBe(true);
  await check(second.id);
  expect(expanded(first.id)).toBe(false); expect(expanded(second.id)).toBe(false);
  await check(first.id);
  expect(expanded(first.id)).toBe(true); expect(expanded(second.id)).toBe(false);
});

test.each(['saved', 'failed'])('cancelling a pending check stays on that exercise after its save %s', async outcome => {
  const { first, second } = serveTwoExercises();
  await mount();
  await expandFirst();
  let release: (() => void) | undefined;
  jest.mocked(AsyncStorage.setItem).mockImplementationOnce(() => new Promise<void>((resolve, reject) => { release = () => outcome === 'saved' ? resolve() : reject(new Error('Storage unavailable')); }));
  const check = () => renderer.root.findAll(node => node.props.testID === `all-day-check-${first.id}` && node.props.onPress)[0];
  const vibrate = jest.spyOn(Vibration, 'vibrate').mockImplementation(() => {}).mockClear();
  try {
    await act(async () => { check().props.onPress(); await new Promise(resolve => setTimeout(resolve, 10)); });
    expect(release).toBeDefined();
    expect(check().props.accessibilityState.checked).toBe(true);
    await act(async () => check().props.onPress());
    await act(async () => { release!(); await new Promise(resolve => setTimeout(resolve, 30)); });
    // The queue keeps a set whose write failed and shows it as done, so the exercise agrees with its rows.
    expect(check().props.accessibilityState.checked).toBe(true);
    expect(vibrate).not.toHaveBeenCalled();
    const expanded = (id: string) => renderer.root.findAll(node => node.props.testID === `all-day-exercise-${id}` && node.props.onPress)[0].props.accessibilityState.expanded;
    expect(expanded(first.id)).toBe(true); expect(expanded(second.id)).toBe(false);
  } finally { release?.(); }
});

test('entering different RPE values updates the weighted exercise summary after every set', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-00000000000${(options?.body as { set_index: number }).set_index}`, logged_at: new Date().toISOString() } as never
    : original(path, options));
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [95, 100, 105, 110].map((weight, index) => ({
    ...exercise.sets[0], id: `70000000-0000-4000-8000-00000000000${index}`, set_number: index + 1, target_reps: 7, target_value: String(weight),
  })) }] }] };
  await mount();
  await expandFirst();
  for (const [index, rpe] of ['6', '7', '8', '8'].entries()) {
    await press(`Edit set ${index + 1}`);
    await press('rpe');
    await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(rpe));
    await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
    await pressControl(`all-day-exercise-${exercise.id}`);
    const effort = renderer.root.findAllByType(Text).find(node => node.props.testID === `all-day-effort-${exercise.id}-0`)!;
    expect(effort.props.children).toBe('RPE\u00a0' + ['6/—/—/—', '6/7/—/—', '6/7/8/—', '6/7/8/8'][index]);
    await expandFirst();
  }
});


test('an empty exercise remembers an RIR choice after reopening the training page', async () => {
  const exercise = plan.days[0].exercises[0];
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/exercises'
    ? { exercises: [{ id: exercise.exercise_id, name: 'Row', name_en: 'Row', exercise_type: 'accessory' }] } as never
    : original(path, options));
  await mount();
  await expandFirst();
  await press('Edit set 1');
  await act(async () => renderer.root.findAll(node => node.props.onPress && !node.props.disabled &&
    node.findAllByType(Text).some(text => text.props.children === 'RPE'))[0].props.onPress());
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(copy()).toContain('RIR —');
  await act(async () => renderer.unmount());
  await mount();
  expect(copy().map(text => text.replace(/\u00a0/g, ' '))).toContain('RIR —');
  await expandFirst();
  await press('Edit set 1');
  await press('rir');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rir');
});


test('adding an empty exercise loads its previous choice into summary, row and editor', async () => {
  const id = '60000000-0000-4000-8000-000000000009';
  await writeEffortChoice(studentId, id, 'rir');
  await mount();
  await act(async () => renderer.root.findByType(AllDayBody).props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onConfirm([id]));
  const block = renderer.root.findByType(AllDayBody).props.sheet.exercises.at(-1);
  expect(block.rows[0].effortKind).toBe('rir');
  await act(async () => renderer.root.findByType(AllDayBody).props.onExpand(null));
  const summary = renderer.root.findAllByProps({ testID: `all-day-effort-${block.exercise.id}-0` })[0];
  expect(String(summary.props.children).replace(/\u00a0/g, ' ')).toBe('RIR —');
  await act(async () => renderer.root.findByType(AllDayBody).props.onExpand(block.exercise.id));
  await act(async () => renderer.root.findAll(node => node.props.testID === `all-day-edit-effort-${block.rows[0].stableSetId}` && node.props.onPress)[0].props.onPress());
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rir');
});

function serveAccessoryWeights(weights = ['20', '20', '17.5']) {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise,
    sets: weights.map((_, index) => ({ ...exercise.sets[0], id: `70000000-0000-4000-8000-00000000000${index}`,
      set_number: index + 1, target_reps: 12, load_mode: 'rpe', target_rpe: '8', intensity_mode: 'rpe', target_value: '8' })),
  }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/exercises') return { exercises: [{ id: exercise.exercise_id, name: 'Row', name_en: 'Row', exercise_type: 'accessory' }] } as never;
    if (path.includes('/sets?') && path.includes('from=1970-01-01')) return { logs: weights.map((weight, index) => ({
      id: `90000000-0000-4000-8000-00000000000${index}`, student_id: studentId,
      plan_exercise_id: '50000000-0000-4000-8000-000000000009', exercise_id: exercise.exercise_id,
      set_index: index, weight_kg: weight, reps: 10, rpe: '7', completed: true, failed: false,
      assumed: false, adhoc: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z',
    })) } as never;
    return original(path, options);
  });
}

test('109 accessory history starts compact, opening shows weight-only history and dismissing writes nothing', async () => {
  serveAccessoryWeights();
  await mount();
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows.map((row: { weightText: string }) => row.weightText))
    .toEqual(['20', '20', '17.5']);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(copy().filter(text => text.startsWith('Last'))).toEqual([]);
  await expandFirst();
  const weights = renderer.root.findAllByType(Text).filter(node => node.props.testID?.startsWith('all-day-weight-'));
  expect(weights).toHaveLength(3);
  expect(weights.every(node => StyleSheet.flatten(node.props.style).color === '#9A4A06')).toBe(true);
  await press('Edit set 1');
  expect(copy().filter(text => text === 'Last')).toEqual(['Last']);
  const badge = renderer.root.findAllByType(Text).find(node => node.props.children === 'Last')!;
  expect(badge.parent!.findAllByType(Text).map(node => node.props.children)).toEqual(['20', 'Last']);
  expect(StyleSheet.flatten(badge.parent!.props.style).flexDirection).toBe('row');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('20');
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/weight-suggestions'))).toHaveLength(0);
});

test('109 changing one history weight clears its gold and preserves other groups and the HTTP contract', async () => {
  serveAccessoryWeights();
  await mount();
  await expandFirst();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('22.5'));
  const weightField = renderer.root.findAll(node => node.props.accessibilityLabel === 'weight' && node.props.onPress)[0];
  expect(StyleSheet.flatten(weightField.findAllByType(Text)[0].props.style).color).toBe('#111827');
  expect(copy().filter(text => text.startsWith('Last'))).toEqual([]);
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows.map((row: { weightText: string }) => row.weightText))
    .toEqual(['22.5', '20', '17.5']);
  const compactWeights = renderer.root.findAllByType(Text).filter(node => node.props.testID?.startsWith('all-day-weight-'));
  expect(compactWeights.map(node => StyleSheet.flatten(node.props.style).color)).toEqual(['#111827', '#9A4A06', '#9A4A06']);
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log');
  expect(writes.length).toBeGreaterThan(0);
  expect(writes[0][1]?.body).toMatchObject({ weight_kg: '22.5', completed: false });
  for (const key of ['previousWeightKg', 'weightPrefilledFromHistory', 'weightEdited']) expect(writes[0][1]?.body).not.toHaveProperty(key);
});

test('109 pound history uses the displayed unit and includes earlier sessions today in the exclusive query range', async () => {
  serveAccessoryWeights();
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/onboarding')) return { unit_preference: 'lb' } as never;
    const result = await original(path, options);
    if (path.includes('from=1970-01-01')) return { logs: (result as { logs: Record<string, unknown>[] }).logs.map(log => ({ ...log, logged_date: gymDayToday() })) } as never;
    return result;
  });
  await mount();
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('44.1');
  expect(copy().filter(text => text === 'Last')).toEqual(['Last']);
  const historyPath = jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.includes('from=1970-01-01'))![0];
  expect(new URL(historyPath, 'https://fixture.test').searchParams.get('to')! > gymDayToday()).toBe(true);
});

test('112 clearing weight restores the last legal history weight on dismissal', async () => {
  serveAccessoryWeights();
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let deliver!: () => void;
  const waiting = new Promise<void>(resolve => { deliver = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('from=1970-01-01')) await waiting;
    return original(path, options);
  });
  await mount();
  await expandFirst();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(''));
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  await act(async () => { deliver(); await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows.map((row: { weightText: string }) => row.weightText))
    .toEqual(['20', '20', '17.5']);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')).toHaveLength(0);
});

test('109 retains the existing gold comparison when an accessory coach weight is changed', async () => {
  serveAccessoryWeights();
  servedPlan.days[0].exercises[0].sets[0] = { ...servedPlan.days[0].exercises[0].sets[0],
    load_mode: 'fixed_weight', target_weight: '22.5' };
  await mount();
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('22.5');
  expect(copy().filter(text => text.startsWith('Last'))).toEqual([]);
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('25'));
  await act(async () => renderer.root.findByType(NumberPad).props.onCancel());
  const weight = renderer.root.findAllByType(Text).find(node => node.props.testID?.startsWith('all-day-weight-'))!;
  expect(StyleSheet.flatten(weight.props.style).color).toBe('#9A4A06');
});

test.each(['bodyweight', 'pct', 'weight_range'] as const)('109 leaves %s editors free of history hints', async load_mode => {
  serveAccessoryWeights();
  servedPlan.days[0].exercises[0].sets[0] = { ...servedPlan.days[0].exercises[0].sets[0],
    load_mode, target_pct: '70', weight_low: '22.5', weight_high: '25' };
  await mount();
  await expandFirst();
  await press(load_mode === 'bodyweight' ? 'Bodyweight, add weight' : 'Edit set 1');
  expect(copy().filter(text => text.startsWith('Last'))).toEqual([]);
});

test.each<[string, string]>([['reps', '13'], ['rpe', '9']])('109 saving only %s removes history provenance while the editor stays open', async (field, value) => {
  serveAccessoryWeights();
  await mount();
  await expandFirst();
  await press('Edit set 1');
  expect(copy()).toContain('Last');
  await press(field);
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(value));
  expect(renderer.root.findByType(NumberPad).props.field).toBe(field);
  expect(copy().filter(text => text.startsWith('Last'))).toEqual([]);
  const weightField = renderer.root.findAll(node => node.props.accessibilityLabel === 'weight' && node.props.onPress)[0];
  expect(weightField.findAllByType(Text)[0].props.children).toBe('20');
  expect(StyleSheet.flatten(weightField.findAllByType(Text)[0].props.style).color).toBe('#111827');
});

const pressPad = async (label: string) => {
  await act(async () => renderer.root.findByType(NumberPad).findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === label)!.props.onPress());
};
test('112 revision: the weight pad keeps its input and focus through a quick RPE edit', async () => {
  await mountRestSets('main_lift', [90, 90]);
  await press('Edit set 1');
  const pad = renderer.root.findByType(NumberPad);
  await pressPad('1'); await pressPad('2');
  const presets = pad.findAllByType(FeedbackPressable).filter(node => node.props.testID?.startsWith('effort-preset-'));
  expect(presets.map(node => node.props.accessibilityLabel)).toEqual(
    ['RPE 6', 'RPE 6.5', 'RPE 7', 'RPE 7.5', 'RPE 8', 'RPE 8.5', 'RPE 9', 'RPE 9.5', 'RPE 10']);
  expect(pad.findAllByType(Text).map(node => node.props.children).filter(value => typeof value === 'string').slice(0, 3)).toEqual(['RPE', 'Lift', ' · Set 1']);
  await pressPad('RPE 8');
  expect(renderer.root.findByType(NumberPad)).toBe(pad);
  expect(pad.props.field).toBe('weight');
  expect(presets[4].props.accessibilityState.selected).toBe(true);
  await pressPad('0');
  await pressPad('Hide keyboard');
  expect(sheetRows()[0]).toMatchObject({ weightText: '120', rpeText: '8' });
  expect(sheetRows()[1].rpeText).toBe('');
});

test('112 revision: a RIR pick while entering reps saves and tracks effort separately', async () => {
  const edits: unknown[] = [];
  registerStudentTelemetry({ scope: () => studentId, emit: event => {
    if (event.action === 'field_edit') edits.push(event.field);
  } });
  try {
    await mountRestSets('accessory', [{ load_mode: 'rir', intensity_mode: 'rpe', rir_target: 2, target_value: '2' }, 90]);
    const row = sheetRows()[0];
    await pressControl('all-day-edit-reps-' + row.stableSetId);
    const pad = renderer.root.findByType(NumberPad);
    await pressPad('1'); await pressPad('RIR 0');
    expect(renderer.root.findByType(NumberPad)).toBe(pad);
    expect(pad.props.field).toBe('reps');
    expect(logBodies().at(-1)).toMatchObject({ reps: 1, actual_rir: 0, rpe: null });
    expect(await readEffortChoices(studentId, [row.exercise.exercise_id])).toEqual({ [row.exercise.exercise_id]: 'rir' });
    expect(edits).toEqual(['rir']);
    await pressPad('2'); await pressPad('Hide keyboard');
    expect(edits).toEqual(['rir', 'reps']);
    expect(logBodies().at(-1)).toMatchObject({ reps: 12, actual_rir: 0, rpe: null });
  } finally {
    registerStudentTelemetry({ scope: () => undefined, emit: () => {} });
  }
});

test('112 revision: two Done taps settle and check once, like the leading circle', async () => {
  await mountRestSets('main_lift', [90, 90]);
  const events = recordHaptics();
  await press('Edit set 1');
  await pressPad('1'); await pressPad('2'); await pressPad('RPE 8'); await pressPad('0');
  const done = renderer.root.findByType(NumberPad).findAllByType(FeedbackPressable)
    .find(node => node.props.accessibilityLabel === 'Done')!.props.onPress;
  await act(async () => { done(); done(); });
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  await waitForWorkout(() => sheetRows()[0].status === 'complete' && ring()?.props.accessibilityLabel === t('training.restRing.expand'));
  expectRest('1:30');
  expect(events).toEqual([[15]]);
  expect(logBodies().filter(body => body.completed || body.failed)).toEqual([
    expect.objectContaining({ weight_kg: '120', rpe: '8', completed: true, failed: false }),
  ]);
});

test('112 revision: picks preserve first-key replacement and fill only the focused field', async () => {
  await mountRestSets('main_lift', [90, 90]);
  await press('Edit set 1');
  await pressPad('RPE 8'); await pressPad('RPE 8');
  await pressPad('1');
  expect(sheetRows()[0]).toMatchObject({ weightText: '1', rpeText: '8' });
  await pressPad('Fill down');
  expect(sheetRows()[1]).toMatchObject({ weightText: '1', rpeText: '' });
  expect(copy()).toContain(' · Set 1 · Filled weight in 1 set below');
  await pressPad('RPE 7');
  expect(copy()).not.toContain(' · Set 1 · Filled weight in 1 set below');
  await press('rpe');
  await pressPad('Fill down');
  expect(sheetRows().map(row => row.rpeText)).toEqual(['7', '7']);
  await pressPad('RPE 8.5');
  await pressPad('5'); await pressPad('Decimal point'); await pressPad('5');
  await pressPad('Hide keyboard');
  expect(sheetRows()[0]).toMatchObject({ weightText: '1', rpeText: '5.5' });
});

test.each(['Done', 'circle'])('112 revision: %s uses the last legal reps with a new effort', async action => {
  await mountRestSets('main_lift', [90, 90]);
  const id = sheetRows()[0].stableSetId;
  await pressControl('all-day-edit-reps-' + id);
  for (const key of ['1', '0', '0', 'RPE 9']) await pressPad(key);
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('100');
  expect(logBodies().at(-1)).toMatchObject({ reps: 10, rpe: '9', completed: false });
  if (action === 'circle') await pressControl('all-day-result-' + id);
  else await pressPad('Done');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(logBodies().at(-1)).toMatchObject({ reps: 10, rpe: '9', completed: true });
  expect(Alert.alert).not.toHaveBeenCalled();
});

test.each(['complete', 'failed', 'warmup', 'extra'])('112 revision: Done only dismisses a %s set', async kind => {
  const [check] = await mountRestSets('main_lift', [90, 90]);
  if (kind === 'complete' || kind === 'failed') {
    await check();
    if (kind === 'failed') await check();
    expect(sheetRows()[0].status).toBe(kind);
    await press('Edit set 1');
  } else {
    await press(kind === 'warmup' ? 'Add warm-up set' : '＋ Add set');
    expect(sheetRows().some(row => row.kind === kind)).toBe(true);
  }
  await pressPad('4');
  const before = logBodies();
  const events = recordHaptics();
  await pressPad('Done');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(logBodies()).toEqual(before);
  expect(events).toEqual([]);
  const edited = sheetRows().find(row => row.weightText === '4');
  if (kind === 'complete' || kind === 'failed') expect(edited?.status).toBe(kind);
  else expect(edited?.kind).toBe(kind);
});

test.each([false, true])('112 revision: Done respects a late circle result (quick pick: %s)', async pick => {
  await mountRestSets('main_lift', [90, 90]);
  const events = recordHaptics();
  const id = sheetRows()[0].stableSetId;
  await act(async () => {
    control('all-day-result-' + id).props.onPress();
    control('all-day-edit-reps-' + id).props.onPress();
  });
  await waitForWorkout(() => sheetRows()[0].status === 'complete' && events.length === 1);
  if (pick) {
    await pressPad('RPE 8');
    expect(logBodies().at(-1)).toMatchObject({ completed: true, failed: false, rpe: '8' });
  }
  const before = logBodies();
  await pressPad('Done');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(events).toEqual([[15]]);
  expect(logBodies()).toEqual(before);
});

test('112 revision: offline Done starts rest locally and delivers the settled row on reconnect', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  await mountRestSets('main_lift', [90, 90]);
  const connect = (online: boolean) => act(async () => {
    network.mock.calls.forEach(([listener]) => listener({
      type: online ? 'wifi' : 'none', isConnected: online, isInternetReachable: online, details: null,
    } as Parameters<typeof listener>[0]));
  });
  await connect(false);
  await press('Edit set 1');
  for (const key of ['9', 'RPE 7.5', '5', 'Done']) await pressPad(key);
  expectRest('1:30');
  expect(sheetRows()[0].status).toBe('complete');
  expect(logBodies()).toEqual([]);
  await connect(true);
  await waitForWorkout(() => logBodies().some(body => body.completed));
  expect(logBodies().at(-1)).toMatchObject({ weight_kg: '95', rpe: '7.5', completed: true, failed: false });
});

test.each<[Locale, string, string]>([
  ['zh', ' · 第 1 组', '完成'], ['zh-Hant', ' · 第 1 組', '完成'], ['en', ' · Set 1', 'Done'],
])('112 revision: %s switches the header and presets with the effort mode', async (locale, suffix, done) => {
  setLocaleOverride(locale);
  await mountRestSets('accessory', [90, 90]);
  await press(t('training.allDay.editSet', [1]));
  const header = renderer.root.findAllByType(FeedbackPressable).find(node =>
    !node.props.accessibilityRole && node.findAllByType(Text).some(text => text.props.children === 'RPE'))!;
  await act(async () => header.props.onPress());
  const pad = renderer.root.findByType(NumberPad);
  const labels = pad.findAllByType(Text).map(node => node.props.children);
  expect(labels).toEqual(expect.arrayContaining(['RIR', suffix, '✓ ' + done]));
  expect(pad.findAllByType(FeedbackPressable).filter(node => node.props.testID?.startsWith('effort-preset-'))).toHaveLength(6);
  await pressPad('RIR 0'); await pressPad('6'); await pressPad(done);
  expect(logBodies().at(-1)).toMatchObject({ actual_rir: 6, rpe: null, completed: true });
});

test('112 all-day keypad has four function keys, effort presets and floating dismissal', async () => {
  await mount(); await expandFirst(); await press('Edit set 1');
  const buttons = () => renderer.root.findByType(NumberPad).findAllByType(FeedbackPressable);
  for (const label of ['Add set', 'Fill up', 'Fill down', 'Done', 'Hide keyboard']) {
    expect(buttons().some(node => node.props.accessibilityLabel === label)).toBe(true);
  }
  expect(copy().some(text => text.startsWith('Next ·'))).toBe(false);
  expect(copy()).toContain('✓ Done');
  expect(buttons().some(node => node.props.accessibilityLabel === 'RPE')).toBe(false);
  await press('rpe');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rpe');
  expect(renderer.root.findAllByType(FeedbackPressable).filter(node => node.props.testID?.startsWith('effort-preset-'))).toHaveLength(9);
  await act(async () => renderer.root.findAll(node => node.props.testID === 'effort-preset-8.5' && node.props.onPress)[0].props.onPress());
  expect(renderer.root.findByType(AllDayBody).props.editor.editing.row.rpeText).toBe('8.5');
  await press('Hide keyboard');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

test('112 switching cells settles invalid input to the last valid value without an extra write', async () => {
  await mount(); await expandFirst(); await press('Edit set 1');
  await press('1'); await press('3'); await press('0');
  await press('reps');
  await press('1'); await press('0'); await press('0');
  await press('rpe');
  const row = renderer.root.findByType(AllDayBody).props.editor.editing.row;
  expect(row).toMatchObject({ weightText: '130', repsText: '10' });
  await press('8'); await press('Decimal point'); await press('5');
  await press('Backspace'); await press('Backspace'); await press('Backspace');
  await press('Hide keyboard');
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0]).toMatchObject({ weightText: '130', repsText: '10', rpeText: '' });
});

const sheetRows = () => renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows as import('../model').WorkoutSetDraft[];
test('first added row teaches deletion once across warm-ups and extra sets without dismissing the keypad', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  const hint = () => renderer.root.findAllByType(Text).filter(text => text.props.children === 'After editing, swipe left on this set to delete it.');
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
  await mount(); await expandFirst();
  await press('Add warm-up set'); await settle();
  expect(hint()).toHaveLength(1);
  expect(renderer.root.findByType(NumberPad).props.contextText).toContain('Warm-up set 1');
  await press('Hide keyboard');
  await act(async () => renderer.unmount());
  await mount(); await expandFirst();
  await press('＋ Add set'); await settle();
  expect(sheetRows().some(row => row.kind === 'extra')).toBe(true);
  expect(hint()).toHaveLength(0);
  await act(async () => renderer.unmount());
  client.clear();
  const other = '10000000-0000-4000-8000-000000000002';
  servedPlan = { ...plan, trainee_id: other };
  useSessionStore.setState({ user: { id: other, phone: '', role: 'coached_student', created_at: plan.created_at } });
  await mount(); await expandFirst();
  await press('＋ Add set'); await settle();
  expect(hint()).toHaveLength(1);
});

test('TalkBack teaches the explicitly appended student exercise row and exposes its real removal action after editing', async () => {
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {}).mockClear();
  const body = () => renderer.root.findByType(AllDayBody);
  await mount();
  await act(async () => body().props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onConfirm(['60000000-0000-4000-8000-000000000009']));
  const exercise = body().props.sheet.exercises.at(-1).exercise;
  await expandExercise(exercise.id);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
  expect(announce).not.toHaveBeenCalled();
  await press('＋ Add set');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
  expect(announce).toHaveBeenCalledWith('After editing, choose Remove set from Actions.');
  await press('Hide keyboard');
  const rowId = body().props.sheet.exercises.at(-1).rows.at(-1).stableSetId;
  expect(renderer.root.findAllByProps({ testID: `all-day-swipe-${rowId}` }).length).toBeGreaterThan(0);
  const editRow = renderer.root.findAll(node => node.props.accessibilityLabel === 'Edit set 2' && node.props.onPress)[0];
  await act(async () => editRow.props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }));
  expect(body().props.sheet.exercises.at(-1).rows).toHaveLength(1);
});

test('scrolling before the preview appears preserves eligibility for the next addition', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const hint = () => copy().includes('After editing, swipe left on this set to delete it.');
  await mount(); await expandFirst();
  await press('Add warm-up set');
  const scroll = renderer.root.findAllByType(ScrollView).find(node => node.props.onScrollBeginDrag)!;
  await act(async () => scroll.props.onScrollBeginDrag({}));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
  expect(hint()).toBe(false);
  await act(async () => scroll.props.onScrollEndDrag({}));
  await press('＋ Add set');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
  expect(hint()).toBe(true);
});

test.each(['note', 'notification shade'])('an interrupted draft write cannot consume or announce the hint behind %s', async interruption => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/bind-requests/mine'
    ? { bind_request: { status: 'accepted', coach_id: 'coach' } } as never : original(path, options));
  const listeners = jest.spyOn(AppState, 'addEventListener');
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {}).mockClear();
  await mount(); await expandFirst();
  let release!: () => void;
  jest.spyOn(SetSyncQueue.prototype, 'saveDraft').mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
  await press('Add warm-up set');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 250)); });
  if (interruption === 'note') {
    await act(async () => renderer.root.findByType(AllDayBody).props.onNote(sheetRows()[0]));
    expect(renderer.root.findAllByType(ExerciseNoteSheet)).toHaveLength(1);
  } else {
    await act(async () => { listeners.mock.calls.filter(([event]) => event === 'blur').forEach(([, listener]) => listener('active')); });
  }
  await act(async () => release());
  expect(announce).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem(`training.added-set-swipe-hint.${studentId}`)).toBeNull();
});

test('a protected saved set appended to a student exercise stays visible and can retry after rejection', async () => {
  const exercise = '60000000-0000-4000-8000-000000000009';
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const log = { id: '91000000-0000-4000-8000-000000000010', student_id: studentId, plan_exercise_id: null, plan_day_id: plan.days[0].id,
    exercise_id: exercise, set_index: 0, weight_kg: '20', reps: 5, rpe: '7', completed: true, failed: false,
    assumed: false, adhoc: true, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' };
  const extra = { ...log, id: '91000000-0000-4000-8000-000000000011', set_index: 1 };
  let logs = [log, extra];
  let protectedSet = true;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (options?.method === 'DELETE' && path === `/sets/${extra.id}`) {
      if (protectedSet) throw new ApiError('backend', 'Coach rated the set', { status: 409, code: 'SET_HAS_COACH_FEEDBACK' });
      logs = [log]; return undefined as never;
    }
    return path.includes('/sets?') ? { logs } as never : original(path, options);
  });
  await mount();
  const body = () => renderer.root.findByType(AllDayBody);
  const block = () => body().props.sheet.exercises.at(-1);
  await act(async () => body().props.onExpand(block().exercise.id));
  const request = async () => {
    await press(t('student.added.removeSet'));
    const confirmation = jest.mocked(Alert.alert).mock.lastCall;
    expect(confirmation?.[0]).toBe(t('student.added.confirmSet'));
    await act(async () => { confirmation![2]?.at(-1)?.onPress?.(); await new Promise(resolve => setTimeout(resolve, 80)); });
  };
  await request();
  expect(block().rows.map((row: { sourceLog: { id: string } }) => row.sourceLog.id)).toEqual([log.id, extra.id]);
  expect(jest.mocked(Alert.alert).mock.lastCall?.[1]).toBe(t('student.added.rated'));
  protectedSet = false;
  await request();
  expect(block().rows.map((row: { sourceLog: { id: string } }) => row.sourceLog.id)).toEqual([log.id]);
});

test('112 one header add-warmup press adds exactly one row while the keyboard is open', async () => {
  await mount(); await expandFirst();
  await press('Add warm-up set');
  expect(sheetRows().filter(row => row.kind === 'warmup')).toHaveLength(1);
  await press('5'); await press('0');
  await press('Add warm-up set');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
  expect(sheetRows().filter(row => row.kind === 'warmup')).toHaveLength(2);
  await press('Hide keyboard');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
  expect(sheetRows().filter(row => row.kind === 'warmup')).toHaveLength(2);
});

test.each([true, false])('112 removable row action preserves cancellation and deletes only its saved set (warm-up: %s)', async warmup => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const first = plan.days[0].exercises[0];
  const log = { id: '90000000-0000-4000-8000-000000000010', student_id: studentId, plan_exercise_id: first.id, exercise_id: first.exercise_id, set_index: 0,
    weight_kg: '80', reps: 5, rpe: '7', completed: true, failed: false, assumed: false, adhoc: false, is_warmup: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' };
  const extra = { ...log, id: '90000000-0000-4000-8000-000000000011', set_index: 1, weight_kg: '20', is_warmup: warmup };
  let logs = [log, extra];
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (options?.method === 'DELETE' && path === `/sets/${extra.id}`) { logs = [log]; return undefined as never; }
    return path.includes('/sets?') ? { logs } as never : original(path, options);
  });
  await mount(); await expandFirst();
  const label = t(warmup ? 'training.warmup.set' : 'training.allDay.editSet', [warmup ? 1 : 2]);
  expect(renderer.root.findAll(node => node.props.accessibilityLabel === 'Edit set 1' && node.props.onPress)[0].props.accessibilityActions).toEqual([]);
  const removeAction = () => renderer.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0];
  expect(removeAction().props.accessibilityActions).toContainEqual({ name: 'remove', label: t('student.added.removeSet') });
  const request = async () => act(async () => removeAction().props.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }));
  await request();
  const options = expect.objectContaining({ onDismiss: expect.any(Function) });
  expect(Alert.alert).toHaveBeenLastCalledWith(t('student.added.confirmSet'), undefined, expect.any(Array), options);
  expect(sheetRows()).toHaveLength(2);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  await act(async () => { jest.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.find(button => button.style === 'cancel')?.onPress?.(); });
  expect(sheetRows()).toHaveLength(2);
  // The revealed swipe button shares the same confirmation path as TalkBack.
  await press(t('student.added.removeSet'));
  expect(Alert.alert).toHaveBeenLastCalledWith(t('student.added.confirmSet'), undefined, expect.any(Array), options);
  await act(async () => {
    jest.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.find(button => button.style === 'destructive')?.onPress?.();
    await new Promise(resolve => setTimeout(resolve, 80));
  });
  expect(sheetRows().map(row => row.sourceLog?.id)).toEqual([log.id]);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([, options]) => options?.method === 'DELETE').map(([path]) => path)).toEqual([`/sets/${extra.id}`]);
});

test('112 warm-ups precede working sets, copy weight/reps, cap at five and never get cameras', async () => {
  await mount(); await expandFirst();
  await press('Add warm-up set');
  expect(sheetRows().map(row => row.kind)).toEqual(['warmup', undefined]);
  expect(sheetRows()[0]).toMatchObject({ weightText: '', repsText: '5', rpeText: '', setIndex: 1 });
  expect(renderer.root.findByType(NumberPad).props.contextText).toContain('Warm-up set 1');
  await press('2'); await press('0');
  await press('Add set'); await press('Add set');
  expect(sheetRows().slice(0, 3).map(row => [row.weightText, row.repsText, row.rpeText])).toEqual([['20', '5', ''], ['20', '5', ''], ['20', '5', '']]);
  await press('Add set'); await press('Add set');
  expect(sheetRows()).toHaveLength(6);
  expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(1);
  expect(renderer.root.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === 'Maximum 5 warm-up sets')?.props.disabled).toBe(true);
  expect(renderer.root.findByType(NumberPad).props.addSetDisabled).toBe(true);
  await press('Hide keyboard');
  await pressControl(`all-day-exercise-${plan.days[0].exercises[0].id}`);
  expect(copy()).toContain('1×5');
  expect(copy()).not.toContain('was 2');
  await tapFinish();
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log').map(([, options]) => options?.body as {is_warmup?: boolean;set_index:number});
  expect(new Set(writes.filter(body => body.is_warmup).map(body => body.set_index)).size).toBe(5);
});

test('112 fill down/up updates only the selected field of working peers including extra sets', async () => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise, sets: [0, 1, 2].map(index => ({ ...exercise.sets[0], id: `70000000-0000-4000-8000-00000000000${index}`, set_number: index + 1, target_value: '135' })) }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-00000000000${(options?.body as {set_index:number}).set_index}`, logged_at: new Date().toISOString() } as never : original(path, options));
  await mount(); await expandFirst();
  await press('Add warm-up set'); await press('2'); await press('0'); await press('Hide keyboard');
  await press('Edit set 3'); await press('Add set'); await press('Hide keyboard');
  await press('Edit set 2'); await press('1'); await press('3'); await press('0');
  await press('Fill down');
  expect(sheetRows().map(row => row.weightText)).toEqual(['20', '135', '130', '130', '130']);
  expect(sheetRows().every(row => row.repsText === '5' && row.rpeText === '')).toBe(true);
  expect(copy().filter(text => text === 'was 135').length).toBeGreaterThanOrEqual(2);
  expect(renderer.root.findByType(NumberPad).props.contextText).toContain('Filled weight in 2 sets below');
  await press('Fill up');
  expect(sheetRows().map(row => row.weightText)).toEqual(['20', '130', '130', '130', '130']);
  await press('rpe');
  expect(renderer.root.findByType(NumberPad).props.contextText).not.toContain('Filled');
});

test('112 completing today drops blank-weight warm-ups even after editing their reps', async () => {
  await mount(); await expandFirst(); await press('Add warm-up set');
  await press('reps'); await press('6'); await press('Hide keyboard');
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')).toHaveLength(0);
  await tapFinish();
  expect(sheetRows().some(row => row.kind === 'warmup')).toBe(false);
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log');
  expect(writes).toHaveLength(0);
  expect(copy()).toContain(t('student.workoutCompletionFlowView.copy001'));
});

test('112 another exercise cell is selectable with the panel open and settles the previous cell', async () => {
  const first = plan.days[0].exercises[0];
  const second = { ...first, id: '50000000-0000-4000-8000-000000000002', sort_order: 1, sets: [{ ...first.sets[0], id: '70000000-0000-4000-8000-000000000002' }] };
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [first, second] }] };
  await mount(); await expandFirst(); await press('Edit set 1');
  await press('9'); await press('5');
  await act(async () => renderer.root.findAll(node => node.props.testID === `all-day-exercise-${second.id}` && node.props.onPress)[0].props.onPress());
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
  await act(async () => renderer.root.findAll(node => node.props.testID === `all-day-edit-reps-${second.sets[0].id}` && node.props.onPress)[0].props.onPress());
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  expect(renderer.root.findByType(AllDayBody).props.editor.editing.row.exercise.id).toBe(second.id);
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0].weightText).toBe('95');
});

test('112 RIR offers six presets and clearing effort fills only warm-up peers', async () => {
  const first = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...first, sets: [{ ...first.sets[0], load_mode: 'rir', intensity_mode: 'rpe', rir_target: 2, target_value: '2' }] }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-00000000000${(options?.body as {set_index:number}).set_index}`, logged_at: new Date().toISOString() } as never : original(path, options));
  await mount(); await expandFirst(); await press('Add warm-up set');
  await press('2'); await press('0'); await press('Add set');
  await press('rir');
  const presets = renderer.root.findAllByType(FeedbackPressable).filter(node => node.props.testID?.startsWith('effort-preset-'));
  expect(presets.map(node => node.props.accessibilityLabel)).toEqual(['RIR 0', 'RIR 1', 'RIR 2', 'RIR 3', 'RIR 4', 'RIR 5']);
  await press('RIR 3');
  expect(sheetRows().map(row => row.rpeText)).toEqual(['', '3', '2']);
  await press('Fill up');
  expect(sheetRows().map(row => row.rpeText)).toEqual(['3', '3', '2']);
  await press('Backspace'); await press('Fill up');
  expect(sheetRows().map(row => row.rpeText)).toEqual(['', '', '2']);
  await press('Fill down');
  expect(renderer.root.findByType(NumberPad).props.contextText).toContain('No sets below');
  await press('RIR 0');
  expect(renderer.root.findByType(NumberPad).props.contextText).not.toContain('No sets below');
});

test.each([false, true])('112 old records retain actuals and extras while warm-ups sort first (warm-ups: %s)', async includeWarmups => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const first = plan.days[0].exercises[0];
  const log = { id: '90000000-0000-4000-8000-000000000000', student_id: studentId, plan_exercise_id: first.id, exercise_id: first.exercise_id, set_index: 0,
    weight_kg: '92.5', reps: 4, rpe: '8', completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' };
  const logs = [log, { ...log, id: 'extra', set_index: 1, weight_kg: '95' }, ...(includeWarmups ? [{ ...log, id: 'warmup4', set_index: 4, is_warmup: true, weight_kg: '40' }, { ...log, id: 'warmup2', set_index: 2, is_warmup: true, weight_kg: '20' }] : [])];
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.includes('/sets?') ? { logs } as never : original(path, options));
  await mount(); await expandFirst();
  expect(sheetRows().map(row => row.weightText)).toEqual(includeWarmups ? ['20', '40', '92.5', '95'] : ['92.5', '95']);
  expect(sheetRows().filter(row => row.kind === 'warmup')).toHaveLength(includeWarmups ? 2 : 0);
  expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(2);
  await pressControl(`all-day-exercise-${first.id}`);
  expect(copy()).toContain('1×4/5');
  expect(copy()).toContain('1×4');
});

test('112 warm-up history cannot become a suggested working weight', async () => {
  serveAccessoryWeights();
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    const response = await original(path, options);
    if (path.includes('/sets?') && path.includes('from=1970-01-01')) return { logs: (response as unknown as {logs: object[]}).logs.map(log => ({ ...log, is_warmup: true })) } as never;
    return response;
  });
  await mount();
  expect(sheetRows().map(row => row.weightText)).toEqual(['', '', '']);
});

test('112 historical warm-ups do not suppress working-set PRs in the completion reward', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const first = plan.days[0].exercises[0];
  const log = { id: '90000000-0000-4000-8000-000000000001', student_id: studentId, plan_exercise_id: '50000000-0000-4000-8000-000000000001', exercise_id: first.exercise_id, set_index: 0,
    weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-08-01', logged_at: '2026-08-01T12:00:00Z' };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.includes('/sets?') && path.includes('from=1970-01-01')
    ? { logs: [log, { ...log, id: '90000000-0000-4000-8000-000000000002', set_index: 1, weight_kg: '120', is_warmup: true }] } as never : original(path, options));
  await mount(); await expandFirst(); await press('Edit set 1');
  await press('1'); await press('1'); await press('0'); await press('Hide keyboard');
  await press('Complete set 1');
  expect(renderer.root.findByType(WorkoutCompletionFlowView).props.presentation).toMatchObject({
    hasPersonalRecord: true, completedSetCount: 1, totalVolumeText: '550',
  });
});

test('112 switching the effort mode settles a cleared required cell before saving', async () => {
  serveAccessoryWeights();
  await mount(); await expandFirst(); await press('Edit set 1');
  await press('Backspace'); await press('Backspace');
  const header = renderer.root.findAllByType(FeedbackPressable).find(node => !node.props.accessibilityRole && node.findAllByType(Text).some(text => text.props.children === 'RPE'))!;
  await act(async () => header.props.onPress());
  expect(sheetRows()[0].weightText).toBe('2');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rir');
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log').every(([, options]) => (options?.body as {weight_kg:string}).weight_kg === '2')).toBe(true);
});

test('112 repair 1: finish today completes edited working sets and excludes warm-ups', async () => {
  const seed = buildDemoSeed(gymDayToday());
  resetDemoBackend();
  useSessionStore.setState({ user: seed.user });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    const response = await demoResponse(path, options);
    const body = JSON.parse(await response.text());
    if (!response.ok) throw new Error(JSON.stringify(body));
    return (options?.schema ? options.schema.parse(body) : body) as never;
  });
  await mount();
  const exercise = renderer.root.findByType(AllDayBody).props.sheet.exercises[0].exercise;
  await expandExercise(exercise.id);
  await press('Add warm-up set'); await press('6'); await press('0');
  await press('Add set'); await press('1'); await press('0'); await press('0'); await press('Hide keyboard');
  await press('Edit set 2'); await press('1'); await press('4'); await press('0');
  await press('Fill down'); await press('rpe'); await press('RPE 8.5');
  await press('Edit set 1');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
  await act(async () => renderer.unmount());
  client.clear();
  useSessionStore.setState({ user: null });
  resetDemoBackend();
  useSessionStore.setState({ user: seed.user });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await mount();
  await expandExercise(exercise.id);
  expect(sheetRows().map(row => row.weightText)).toEqual(['60', '100', '145', '140', '140']);
  await press('Add warm-up set'); await press('Hide keyboard');
  // Returning from settings remounts the screen, retaining the account's queue.
  await act(async () => renderer.unmount()); await mount();
  const pullup = renderer.root.findByType(AllDayBody).props.sheet.exercises.at(-1).exercise;
  await act(async () => renderer.root.findAll(node => node.props.testID === `all-day-exercise-${pullup.id}` && node.props.onPress)[0].props.onPress());
  await press('Edit set 1'); await press('rir'); await press('Hide keyboard');
  await press('Add warm-up set'); await press('Hide keyboard');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
  await tapFinish();
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)); });
  expect(renderer.root.findByType(WorkoutCompletionFlowView).props.presentation).toMatchObject({
    completedSetCount: 15, totalReps: 120, totalVolumeText: '10,375',
    exercises: expect.arrayContaining([expect.objectContaining({ id: exercise.id, completedSetCount: 3 })]),
  });
  const body = jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/complete'))?.[1]?.body;
  expect(body).toMatchObject({ fill_remaining: true, fill: expect.arrayContaining([
    expect.objectContaining({ plan_exercise_id: exercise.id, set_index: 1, weight_kg: '140', rpe: '8.5' }),
    expect.objectContaining({ plan_exercise_id: exercise.id, set_index: 2, weight_kg: '140' }),
  ]) });
}, 30_000);

test('112 repair 1: finish today completes saved pending actuals without losing edited weight or effort', async () => {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, days: [{ ...plan.days[0], exercises: [{ ...exercise,
    sets: [0, 1, 2].map(index => ({ ...exercise.sets[0], id: `set-${index}`, set_number: index + 1, target_value: '145' })),
  }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const logs: import('@/api/domains/sets').SetLog[] = [1, 2].map(index => ({ id: `90000000-0000-4000-8000-00000000000${index}`,
    student_id: studentId, plan_exercise_id: exercise.id, exercise_id: exercise.exercise_id,
    set_index: index, weight_kg: '140', reps: 5, rpe: index === 1 ? '8.5' : null,
    completed: false, failed: false, assumed: false, adhoc: false, logged_date: gymDayToday(), logged_at: new Date().toISOString() }));
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('/sets?')) return { logs } as never;
    if (path === '/sets/log') {
      const body = options?.body as import('@/api/domains/sets').SetLogUpsertRequest;
      const id = `90000000-0000-4000-8000-00000000000${body.set_index}`;
      const logged_at = new Date().toISOString();
      const existing = logs.find(log => log.set_index === body.set_index);
      if (existing) Object.assign(existing, body, { logged_at });
      else logs.push({ ...logs[0], ...body, id, logged_at, rpe: body.rpe ?? null });
      return { id, logged_at } as never;
    }
    if (path.endsWith('/complete')) {
      const completed_at = new Date().toISOString();
      servedPlan = { ...servedPlan, days: [{ ...servedPlan.days[0], completed_at }] };
      return { id: 'completion', plan_day_id: plan.days[0].id, student_id: studentId, source: 'manual', completed_at } as never;
    }
    return original(path, options);
  });
  await mount();
  await tapFinish();
  expect(renderer.root.findByType(WorkoutCompletionFlowView).props.presentation).toMatchObject({
    completedSetCount: 3, totalVolumeText: '2,125',
  });
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log').map(([, options]) => options?.body);
  expect(writes).toEqual([]);
  expect(jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/complete'))?.[1]?.body)
    .toEqual({ fill_remaining: true, fill: [
      { plan_exercise_id: exercise.id, set_index: 1, weight_kg: '140', reps: 5, rpe: '8.5' },
      { plan_exercise_id: exercise.id, set_index: 2, weight_kg: '140', reps: 5 },
    ] });
});

test.each(['warmup', 'extra'])('112 repair 1: copied %s defaults are not original saved weights', async kind => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-${String((options?.body as { set_index: number }).set_index).padStart(12, '0')}`, logged_at: new Date().toISOString() } as never
    : original(path, options));
  await mount(); await expandFirst();
  if (kind === 'warmup') {
    await press('Add warm-up set'); await press('6'); await press('0'); await press('Add set');
  } else {
    await press('Edit set 1'); await press('Add set');
  }
  await press('1'); await press('0'); await press('0'); await press('Hide keyboard');
  expect(copy()).not.toContain(kind === 'warmup' ? 'was 60' : 'was 80');
});

test.each(['manual', 'fill'])('112 repair 1: %s original weight survives queue restoration and server reconciliation', async method => {
  const seed = buildDemoSeed(gymDayToday());
  resetDemoBackend();
  useSessionStore.setState({ user: seed.user });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    const response = await demoResponse(path, options);
    const body = JSON.parse(await response.text());
    if (!response.ok) throw new Error(JSON.stringify(body));
    return (options?.schema ? options.schema.parse(body) : body) as never;
  });
  await mount();
  const exerciseId = sheetRows()[0].exercise.id;
  const expand = () => expandExercise(exerciseId);
  await expand(); await press('Add warm-up set'); await press('6'); await press('0');
  await press('Add set'); await press('1'); await press('0'); await press('0'); await press('Hide keyboard');
  await press('Warm-up set 1');
  if (method === 'manual') { await press('7'); await press('0'); }
  else await press('Fill down');
  await press('Hide keyboard');
  const label = method === 'manual' ? 'was 60' : 'was 100';
  expect(copy()).toContain(label);
  // Refresh retires server-confirmed outbox receipts; provenance must outlive them.
  await act(async () => { await client.invalidateQueries(); await new Promise(resolve => setTimeout(resolve, 100)); });
  await act(async () => renderer.unmount()); client.clear();
  useSessionStore.setState({ user: null }); useSessionStore.setState({ user: seed.user });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  await mount(); await expand();
  expect(copy()).toContain(label);
}, 30_000);

test('112 repair 1: slow original-weight storage cannot reverse rapid numeric edits', async () => {
  await mount(); await expandFirst();
  await press('Add warm-up set'); await press('6'); await press('0'); await press('Hide keyboard');
  await press('Warm-up set 1');
  const write = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
  let release!: () => void;
  let blocked = false;
  jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, value) => {
    if (!blocked && key.startsWith('training.set-sync.') && JSON.parse(value).originalWeights) {
      blocked = true;
      await new Promise<void>(resolve => { release = resolve; });
    }
    return write(key, value);
  });
  await press('7'); await press('0');
  expect(blocked).toBe(true);
  await act(async () => { release(); });
  await press('Hide keyboard');
  expect(sheetRows().find(row => row.kind === 'warmup')?.weightText).toBe('70');
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log');
  expect(writes.at(-1)?.[1]?.body).toMatchObject({ weight_kg: '70', completed: true, is_warmup: true });
});

test('121 an old visit never opens the previous workout reminder', async () => {
  servedPlan = { ...plan, actual_completion_date_enabled: true };
  await AsyncStorage.setItem(`training.session-visit.v1.${studentId}.${plan.id}.${plan.days[0].id}`, '2026-11-24');
  await mount();
  expect(renderer.root.findAllByProps({ testID: 'resume-complete' })).toHaveLength(0);
});

test('121 the final prescribed result celebrates and completes without filling, staying on the same day', async () => {
  servedPlan = { ...plan, days: [...plan.days, { ...plan.days[0], id: '40000000-0000-4000-8000-000000000009', day_of_week: 2 }] };
  await mount();
  jest.useFakeTimers();
  await press('Complete exercise');
  await act(async () => { await jest.advanceTimersByTimeAsync(100); });
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(1);
  const posts = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(posts).toHaveLength(1);
  expect(posts[0][1]?.body).toBeUndefined();
  await act(async () => { await jest.advanceTimersByTimeAsync(5000); });
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(true);
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(plan.days[0].id);
});

test('121 a held day remains editable: changing a filled set to failed preserves it through undo', async () => {
  const seed = buildDemoSeed(gymDayToday());
  resetDemoBackend();
  useSessionStore.setState({ user: seed.user });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    const response = await demoResponse(path, options);
    const data = JSON.parse(await response.text());
    if (!response.ok) throw new Error(JSON.stringify(data));
    return (options?.schema ? options.schema.parse(data) : data) as never;
  });
  await mount();
  const dayId = renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id;
  const body = () => renderer.root.findByType(AllDayBody).props;
  const row = () => body().sheet.exercises[0].rows[0];
  await tapFinish();
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({ goal: '', achieved: '', improve: '' }));
  const actual = await demoResponse(`/students/${seed.user.id}/sets`);
  expect(JSON.parse(await actual.text()).logs).toContainEqual(expect.objectContaining({ plan_exercise_id: row().exercise.id, set_index: 0, filled_by: 'hold' }));
  expect(body().editable).toBe(true);
  expect(row().sourceLog).toMatchObject({ assumed: true, filled_by: 'hold' });
  await act(async () => body().onResult(row()));
  expect(row().status).toBe('failed');
  await press(t('student.todayWorkoutScreen.copy023'));
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(dayId);
  expect(row().sourceLog).toMatchObject({ failed: true, assumed: false });
  expect(body().sheet.exercises[0].rows[1].sourceLog).toBeNull();
});

test('all-day weight correction saves the last valid edit without queuing an out-of-range value', async () => {
  await mount(); await expandFirst(); await press('Edit set 1');
  for (const digit of '10000') await press(digit);
  await press(t('designSystem.numberPad.backspace')); await press(t('designSystem.numberPad.backspace'));
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log');
  expect(writes.map(([, options]) => (options?.body as { weight_kg: string }).weight_kg)).toEqual(['1', '10', '100', '1000', '1000', '100']);
  expect(sheetRows()[0].sourceLog?.weight_kg).toBe('100');
});

async function seedUnreleasedHold() {
  const day = plan.days[0];
  await AsyncStorage.setItem('training.completion-gate.v1.' + studentId, JSON.stringify({
    [day.id]: { released: false, completed: false, startedAt: new Date().toISOString(), body: {
      fill_remaining: true, fill: [{ plan_exercise_id: day.exercises[0].id, set_index: 0, weight_kg: '80', reps: 5 }],
    } },
  }));
}

test('an unreleased hold never replaces a fresh edit on the next hold', async () => {
  await seedUnreleasedHold();
  await mount(); await expandFirst();
  await press('Edit set 1'); await press('9'); await press('0'); await press('Hide keyboard');
  await tapFinish();
  const posts = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(posts).toHaveLength(1);
  expect(posts[0][1]?.body).toMatchObject({ fill_remaining: true, fill: [{ weight_kg: '90' }] });
});

test('an unreleased hold cannot block automatic completion when the last set is recorded', async () => {
  await seedUnreleasedHold();
  await mount();
  await press('Complete exercise');
  const posts = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(posts).toHaveLength(1);
  expect(posts[0][1]?.body).toBeUndefined();
});

test('an unreleased hold cannot disable undo after completion on another device', async () => {
  await seedUnreleasedHold();
  servedPlan = { ...plan, days: [{ ...plan.days[0], completed_at: new Date().toISOString() }] };
  await mount();
  expect(copy()).toContain(t('training.finish.undo'));
});

test('128 keeps both targets visible in the expanded set, including while editing', async () => {
  serveAccessoryWeights();
  const first = servedPlan.days[0].exercises[0].sets[0];
  Object.assign(first, { load_mode: 'weight_range', target_rpe: null, weight_low: '190', weight_high: '195', rpe_low: '8', rpe_high: '9' });
  await mount();
  await expandFirst();
  const target = () => renderer.root.findByProps({ testID: `all-day-target-${first.id}` }).props.children;
  expect(target()).toContain('190–195 kg');
  expect(target()).toContain('RPE 8–9');
  await press('Edit set 1');
  expect(target()).toContain('RPE 8–9');
});

test('130 expanded rows replace reference formulas after checking and restore them on failure', async () => {
  const day = plan.days[0];
  const exercise = day.exercises[0];
  const first = { ...exercise.sets[0], target_value: '190' };
  const ref = { ...first, ref_row_key: exercise.id, ref_set_number: 1, target_value: null };
  const sets = [
    first,
    { ...ref, id: 'pct', set_number: 2, load_mode: 'pct' as const, pct_anchor: 'top_set' as const, target_pct: '92' },
    { ...ref, id: 'drop', set_number: 3, load_mode: 'free_weight' as const, top_set_drop_kg: '10' },
  ];
  servedPlan = { ...plan, days: [{ ...day, exercises: [{ ...exercise, row_key: exercise.id, sets }] }] };
  await mount();
  await expandFirst();
  const weights = () => renderer.root.findAllByType(Text)
    .filter(node => node.props.testID?.startsWith('all-day-weight-')).map(node => node.props.children);
  expect(weights()).toEqual(['190', '92%', '−10 kg']);
  expect(copy()).toContain('Finish set 1 first');
  await pressControl(`all-day-result-${first.id}`);
  expect(weights()).toEqual(['190', '172.5', '180']);
  expect(copy()).toContain('From set 1, 190 kg');
  await pressControl(`all-day-result-${first.id}`);
  expect(weights()).toEqual(['190', '92%', '−10 kg']);
});

test('130 a custom lift uses the named competition estimate even when absent from today, then registered fallback', async () => {
  setLocaleOverride('zh');
  const day = plan.days[0];
  const exercise = day.exercises[0];
  const pct = { ...exercise.sets[0], load_mode: 'pct' as const, target_pct: '75', pct_lift: 'squat' as const };
  const sets = [
    pct,
    { ...pct, id: 'estimated', set_number: 2, pct_anchor: 'e1rm' as const },
    { ...pct, id: 'fallback', set_number: 3, pct_anchor: 'e1rm' as const, pct_lift: 'bench' as const },
  ];
  servedPlan = { ...plan, days: [{ ...day, exercises: [{ ...exercise, sets }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/onboarding')) return { squat_1rm_kg: '200', bench_1rm_kg: '125' } as never;
    if (path === '/exercises') return { exercises: [
      { id: 'competition', name: '深蹲', main_lift_family: 'squat', is_competition_lift: true },
    ] } as never;
    return original(path, options);
  });
  await trainingE1RMRepository.replaceHistory(studentId, [{
    id: 'point', exerciseId: 'competition', studentId, computedAt: new Date(), setLogId: 'logged',
    e1RMKg: 220, sourceWeightKg: 220, sourceReps: 1, sourceRPE: null, confidence: 'normal', origin: 'imported',
  }]);
  await mount();
  await expandFirst();
  expect(sheetRows().map(row => row.weightText)).toEqual(['150', '165', '92.5']);
  expect(copy()).toEqual(expect.arrayContaining(['按深蹲 1RM 200 kg 换算', '按深蹲 e1RM 220 kg 换算', '按卧推 1RM 125 kg 换算']));
});

const benchTriple = { load_mode: 'rpe', target_rpe: '8', target_reps: 3, intensity_mode: 'rpe', target_value: '8' } as const;
test('before opening Growth, six-rep history feeds both percentage anchors and the deadlift RPE range', async () => {
  const day = plan.days[0];
  const exercise = day.exercises[0];
  const pct = { ...exercise.sets[0], load_mode: 'pct' as const, target_pct: '75', pct_anchor: 'e1rm' as const };
  const sets = [
    pct,
    { ...pct, id: 'named', set_number: 2, pct_lift: 'deadlift' as const },
    { ...pct, id: 'registered', set_number: 3, pct_anchor: 'registered_1rm' as const },
    { ...exercise.sets[0], ...benchTriple, id: 'rpe', set_number: 4 },
    { ...exercise.sets[0], id: 'lighter', set_number: 5, target_value: '165' },
  ];
  servedPlan = { ...plan, days: [{ ...day, exercises: [{ ...exercise, sets }] }] };
  const exerciseId = exercise.exercise_id;
  const yesterday = new Date(Date.now() - 86400000);
  const six = {
    id: 'six', student_id: studentId, exercise_id: exerciseId, plan_exercise_id: 'previous', set_index: 0,
    weight_kg: '157.2', reps: 6, rpe: '8', completed: true, failed: false, assumed: false, adhoc: false,
    logged_date: gymDayToday(yesterday), logged_at: yesterday.toISOString(),
  };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/onboarding')) return { deadlift_1rm_kg: '180' } as never;
    if (path === '/exercises') return { exercises: [
      { id: exerciseId, name: 'Deadlift', main_lift_family: 'deadlift', is_competition_lift: true },
    ] } as never;
    if (path.includes('/sets?') && path.includes('1970-01-01')) return { logs: [six] } as never;
    return original(path, options);
  });
  await trainingE1RMRepository.replaceHistory(studentId, [{
    id: 'old', studentId, exerciseId, setLogId: 'five', computedAt: new Date(Date.now() - 2 * 86400000),
    sourceWeightKg: 150, sourceReps: 5, sourceRPE: 8, e1RMKg: 185, confidence: 'normal', origin: 'logged',
  }]);
  await mount();
  await expandFirst();
  expect(sheetRows().slice(0, 3).map(row => row.weightText)).toEqual(['150', '150', '135']);
  expect(copy()).toContain('167.5–177.5 kg');
  expect(await trainingE1RMRepository.unacknowledgedPRs(studentId)).toEqual([]);
  expect((await trainingE1RMRepository.historySnapshot(studentId)).points.map(point => point.setLogId)).toEqual(['five']);
  const fullHistory = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.includes('/sets?') && path.includes('from=1970-01-01'));
  expect(fullHistory).toHaveLength(1);
  // 165 × 5 without RPE gives 192.5. It beats the old point, but not yesterday's 200.
  await pressControl('all-day-result-lighter');
  await waitForWorkout(() => sheetRows()[4].status === 'complete');
  const after = (await trainingE1RMRepository.historySnapshot(studentId)).points;
  expect(after.at(-1)?.e1RMKg).toBeCloseTo(192.5);
  expect(JSON.parse((await AsyncStorage.getItem(trainingConstants.STORAGE_KEYS.e1rm))!).prs).toEqual([]);
  expect(sheetRows().slice(0, 2).map(row => row.weightText)).toEqual(['150', '150']);
  expect(copy()).toContain('167.5–177.5 kg');
});

const serveBench = (targets: Partial<PlanSet>[], profile: object | null = null) => {
  const day = plan.days[0];
  const exercise = day.exercises[0];
  const sets = targets.map((target, index) => ({
    ...exercise.sets[0], ...benchTriple, ...target, id: `bench-${index}`, set_number: index + 1,
  }));
  servedPlan = { ...plan, days: [{ ...day, exercises: [{ ...exercise, sets }] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/onboarding')) return profile as never;
    if (path === '/exercises') return { exercises: [exercise.exercise_id, 'other-bench'].map(id => ({
      id, name: 'Bench', exercise_type: 'main_lift', main_lift_family: 'bench', is_competition_lift: true,
    })) } as never;
    if (path === '/sets/log') {
      const index = (options?.body as { set_index: number }).set_index;
      return { id: `90000000-0000-4000-8000-00000000000${index}`, logged_at: new Date().toISOString() } as never;
    }
    return original(path, options);
  });
};
const benchHistory = () => trainingE1RMRepository.replaceHistory(studentId, [{
  id: 'past', studentId, exerciseId: 'other-bench', computedAt: new Date(Date.now() - 86400000),
  setLogId: 'past', e1RMKg: 133.3, sourceWeightKg: 133.3, sourceReps: 1, sourceRPE: 10,
  confidence: 'normal', origin: 'logged',
}]);
const benchResult = (index: number) => pressControl(`all-day-result-bench-${index}`);
const benchInput = async (index: number, label: string) => {
  const row = renderer.root.findByProps({ testID: `all-day-row-bench-${index}` });
  await act(async () => row.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === label)!.props.onPress());
};

test('133 four hints appear without a keyboard, only the tapped field edits, and clearing restores the hint', async () => {
  serveBench([{}, {}, {}, {}]);
  await benchHistory();
  await mount();
  await expandFirst();
  const hint = 'Suggested weight 112.5 to 117.5 kilograms';
  expect(copy().filter(text => text === 'Suggested, RPE 8')).toHaveLength(4);
  expect(copy().filter(text => text === '112.5–117.5 kg')).toHaveLength(4);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(sheetRows().map(row => row.weightText)).toEqual(['', '', '', '']);
  await benchInput(0, hint);
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('115'));
  expect(copy()).toContain('Weight kg');
  expect(copy().filter(text => text === 'Suggested, RPE 8')).toHaveLength(3);
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(''));
  expect(copy().filter(text => text === 'Suggested, RPE 8')).toHaveLength(4);
  await benchInput(1, 'rpe');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rpe');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('9'));
  expect(copy().filter(text => text === 'Suggested, RPE 8')).toHaveLength(4);
  expect(copy().filter(text => text === '112.5–117.5 kg')).toHaveLength(4);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/weight-suggestions'))).toBe(false);
});

const benchInterval = { load_mode: 'rpe_range', target_rpe: null, rpe_low: '7', rpe_high: '8' } as const;
const logBodies = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')
  .map(([, options]) => options?.body as import('@/api/domains/sets').SetLogUpsertRequest);

test.each<[Locale, string, string]>([
  ['zh', '按 RPE 7–8 推荐', '推荐重量 110 到 117.5 公斤'],
  ['zh-Hant', '按 RPE 7–8 推薦', '推薦重量 110 到 117.5 公斤'],
  ['en', 'Suggested, RPE 7–8', 'Suggested weight 110 to 117.5 kilograms'],
])('133 %s shows an interval as placeholder only, including first video and result writes', async (locale, title, label) => {
  setLocaleOverride(locale);
  serveBench([benchInterval, { ...benchInterval, target_weight: '80' }], { bench_1rm_kg: '133.3' });
  await mount();
  await expandFirst();
  expect(copy()).toContain(title);
  expect(copy()).toContain('7–8');
  expect(renderer.root.findAllByProps({ accessibilityLabel: label }).length).toBeGreaterThan(0);
  expect(sheetRows().map(row => [row.weightText, row.rpeText])).toEqual([['', ''], ['80', '7']]);
  const camera = renderer.root.findAllByType(VideoAttachmentControls)[0];
  expect(camera.props.buildLogRequest()).toMatchObject({ weight_kg: null, rpe: null });
  expect(camera.props.badge).toMatchObject({ weightKg: null, rpe: null });
  await benchResult(0);
  expect(logBodies().at(-1)).toMatchObject({ completed: true, weight_kg: null, rpe: null });
  expect(copy()).not.toContain(title);
  expect(renderer.root.findByProps({ testID: 'all-day-weight-bench-0' }).props.children).toBe('—');
  await benchResult(0);
  expect(logBodies().at(-1)).toMatchObject({ failed: true, weight_kg: null, rpe: null });
  expect(copy()).not.toContain(title);
  await benchResult(0);
  expect(copy()).toContain(title);
  expect(sheetRows()[0].rpeText).toBe('');
});

test('133 checking, editing, failing and clearing a bench set update only empty pending hints', async () => {
  serveBench([{}, {}, {}, {}]);
  await benchHistory();
  await mount();
  await expandFirst();
  const hint = 'Suggested weight 112.5 to 117.5 kilograms';
  const enter = async (value: string) => act(async () => renderer.root.findByType(NumberPad).props.onChangeText(value));
  await benchInput(1, hint);
  await enter('110');
  await benchInput(0, hint);
  await enter('115');
  await benchInput(0, 'rpe');
  await enter('9');
  await benchResult(0);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(copy().filter(text => text === '107.5–115 kg')).toHaveLength(2);
  expect(sheetRows()[1].weightText).toBe('110');
  await press('Edit set 1');
  await enter('100');
  expect(copy().filter(text => text === '95–100 kg')).toHaveLength(2);
  await benchResult(0);
  expect(copy().filter(text => text === '112.5–117.5 kg')).toHaveLength(2);
  await benchResult(0);
  expect(sheetRows().map(row => row.weightText)).toEqual(['100', '110', '', '']);
  expect(copy().filter(text => text === 'Weight kg')).toHaveLength(2);
});

test('133 confirming finish never sends the displayed range or the RPE lower bound', async () => {
  serveBench([benchInterval, {}], { bench_1rm_kg: '133.3', unit_preference: 'lb' });
  await mount();
  await expandFirst();
  expect(copy()).toContain('245–260 lb');
  expect(renderer.root.findAllByProps({ accessibilityLabel: 'Suggested weight 245 to 260 pounds' }).length).toBeGreaterThan(0);
  await tapFinish();
  expect(logBodies()).toEqual([]);
  expect(jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/complete'))?.[1]?.body)
    .toEqual({ fill_remaining: true });
  expect(sheetRows().map(row => row.sourceLog?.weight_kg)).toEqual([null, null]);
  expect(sheetRows()[0].sourceLog?.rpe).toBeNull();
});

test('133 waits for local history before showing sets and survives a failed read', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '46.4' });
  let rejectRead!: () => void;
  const read = new Promise<never>((_, reject) => { rejectRead = () => reject(new Error('unreadable history')); });
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockReturnValue(read);
  await mount();
  expect(renderer.root.findAllByType(AllDayBody)).toHaveLength(0);
  await act(async () => rejectRead());
  await expandFirst();
  expect(copy().filter(text => text === '37.5–40 kg')).toHaveLength(2);
});

test('133 an interval without a qualifying estimate keeps the existing collapsed row and RPE prefill', async () => {
  serveBench([benchInterval]);
  await mount();
  await expandFirst();
  expect(copy()).not.toContain('Suggested, RPE 7–8');
  expect(sheetRows()[0].rpeText).toBe('7');
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('');
});

const serveBenchLogs = (patches: object[]) => {
  const first = servedPlan.days[0].exercises[0];
  const logs = patches.map((patch, index) => ({
    id: `logged-${index}`, student_id: studentId, plan_exercise_id: first.id, exercise_id: first.exercise_id,
    set_index: index, weight_kg: '115', reps: 3, rpe: '8', completed: true, failed: false, assumed: false,
    adhoc: false, is_warmup: false, logged_date: gymDayToday(), logged_at: new Date().toISOString(), ...patch,
  }));
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.includes('/sets?') ? { logs } as never : original(path, options));
};

test('133 a saved coach calibration still applies when editing a completed set locally', async () => {
  serveBench([{}, {}, {}]);
  serveBenchLogs([{ coach_rpe: '9' }, { completed: false, weight_kg: '97.5' }]);
  await mount();
  await expandFirst();
  expect(copy()).toContain('107.5–115 kg');
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('100'));
  expect(copy()).toContain('95–100 kg');
  expect(sheetRows()[1].weightText).toBe('97.5');
  expect(logBodies().at(-1)).toMatchObject({ weight_kg: '100', rpe: '8' });
});

test('133 imported pending sets keep their inputs and show the fields without becoming today’s source', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '46.4' });
  serveBenchLogs([{ assumed: true }]);
  await mount();
  await expandFirst();
  expect(copy()).toContain('37.5–40 kg');
  expect(copy()).toContain('Weight kg');
  expect(sheetRows()[0]).toMatchObject({ weightText: '115', status: 'pending' });
});

test('133 switching to a repeated bench closes the hidden editor and follows the same-day set', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '133.3' });
  const day = servedPlan.days[0];
  const first = day.exercises[0];
  day.exercises.push({ ...first, id: 'repeat', sort_order: 1,
    sets: [{ ...first.sets[0], id: 'more', plan_exercise_id: 'repeat' }] });
  serveBenchLogs([{ rpe: '9' }]);
  await mount();
  await expandFirst();
  await benchInput(1, 'reps');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  await pressControl('all-day-exercise-repeat');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(copy()).toContain('107.5–115 kg');
  await expandFirst();
  await press('Edit set 1');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('weight');
  await pressControl('all-day-exercise-repeat');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

test('133 a stored point from a known warmup, failure or incomplete set cannot replace registration', async () => {
  serveBench([{}], { bench_1rm_kg: '46.4' });
  const day = servedPlan.days[0];
  const exercise = day.exercises[0];
  servedPlan.days.push({ ...day, id: 'prior', week_number: 2, day_of_week: 3, exercises: [{
    ...exercise, id: 'prior-press', plan_day_id: 'prior',
    sets: [{ ...exercise.sets[0], id: 'warmup', set_type: 'warmup', plan_exercise_id: 'prior-press' }],
  }] });
  serveBenchLogs([{ plan_exercise_id: 'prior-press' }, { plan_exercise_id: 'other', is_warmup: true },
    { plan_exercise_id: 'other', failed: true }, { plan_exercise_id: 'other', completed: false }]);
  await trainingE1RMRepository.replaceHistory(studentId, [0, 1, 2, 3].map(index => ({
    id: `p-${index}`, studentId, exerciseId: exercise.exercise_id, computedAt: new Date(Date.now() - 86400000),
    setLogId: `logged-${index}`, e1RMKg: 133.3, sourceWeightKg: 115, sourceReps: 3, sourceRPE: 8,
    confidence: 'normal', origin: 'logged',
  })));
  await mount();
  await expandFirst();
  expect(copy()).toContain('37.5–40 kg');
});

test('133 offline failure excludes the original server point even when the queue replaces the log ID', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  serveBench([{}, {}], { bench_1rm_kg: '46.4' });
  serveBenchLogs([{ rpe: '9' }]);
  await trainingE1RMRepository.replaceHistory(studentId, [{
    id: 'today', studentId, exerciseId: plan.days[0].exercises[0].exercise_id, computedAt: new Date(Date.now() - 60000),
    setLogId: 'logged-0', e1RMKg: 128.92, sourceWeightKg: 115, sourceReps: 3, sourceRPE: 9,
    confidence: 'normal', origin: 'logged',
  }]);
  await mount();
  await expandFirst();
  await act(async () => {
    network.mock.calls.forEach(([listener]) => listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]));
  });
  expect(copy()).toContain('107.5–115 kg');
  await benchResult(0);
  expect(copy()).toContain('37.5–40 kg');
  expect(logBodies()).toEqual([]);
});

test('133 completing the first set through video creates a real log with empty weight and effort', async () => {
  serveBench([benchInterval, {}], { bench_1rm_kg: '133.3' });
  await mount();
  await expandFirst();
  const camera = renderer.root.findAllByType(VideoAttachmentControls)[0];
  await act(async () => { await camera.props.ensureSetLog(); });
  expect(logBodies()).toEqual([expect.objectContaining({ weight_kg: null, rpe: null })]);
});

test('133 an open set on a settled day still suggests a weight from the registered 1RM', async () => {
  serveBench([benchInterval], { bench_1rm_kg: '133.3' });
  const settled = { ...servedPlan.days[0], completed_at: new Date(Date.now() - 86400000).toISOString() };
  servedPlan = { ...servedPlan, days: [settled, { ...plan.days[0], id: 'open', day_of_week: 4, exercises: [] }] };
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(settled.id));
  await expandFirst();
  expect(copy()).toContain('Suggested, RPE 7–8');
  expect(copy()).toContain('110–117.5 kg');
  expect(control('all-day-result-bench-0').props.disabled).toBe(false);
});

test('133 a later coach calibration of a historical log takes priority over the original point', async () => {
  serveBench([{}]);
  serveBenchLogs([{ plan_exercise_id: 'prior-press', coach_rpe: '9' }]);
  await trainingE1RMRepository.replaceHistory(studentId, [{
    id: 'prior', studentId, exerciseId: plan.days[0].exercises[0].exercise_id, computedAt: new Date(Date.now() - 86400000),
    setLogId: 'logged-0', e1RMKg: 133.3, sourceWeightKg: 115, sourceReps: 3, sourceRPE: 8,
    confidence: 'normal', origin: 'logged',
  }]);
  await mount();
  await expandFirst();
  expect(copy()).toContain('107.5–115 kg');
});

test('133 day changes keep the week strip and render remembered fields on the first frame while history refreshes', async () => {
  serveBench([{}]);
  await benchHistory();
  const first = servedPlan.days[0];
  const exercise = first.exercises[0];
  const later = { ...first, id: 'later-day', day_of_week: 3, exercises: [{
    ...exercise, id: 'later-lift', plan_day_id: 'later-day',
    sets: [{ ...exercise.sets[0], id: 'later-set', plan_exercise_id: 'later-lift' }],
  }] };
  servedPlan.days.push(later);
  const frames: { day?: string; loading: boolean; hint: boolean }[] = [];
  let watching = false;
  const observe = () => {
    if (!watching) return;
    const strip = renderer.root.findAllByType(TrainingWeekStrip)[0];
    frames.push({ day: strip?.props.strip.selectedDay.id, loading: renderer.root.findAllByType(ActivityIndicator).length > 0,
      hint: copy().includes('112.5–117.5 kg') });
  };
  await act(async () => { renderer = create(<QueryClientProvider client={client}>
    <Profiler id="day" onRender={observe}><TodayWorkoutView /></Profiler>
  </QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  await expandFirst();
  expect(copy()).toContain('112.5–117.5 kg');
  const snapshot = await trainingE1RMRepository.historySnapshot(studentId);
  let finish!: () => void;
  const pending = new Promise<typeof snapshot>(resolve => { finish = () => resolve({ ...snapshot, points: snapshot.points.map(point => ({ ...point, e1RMKg: 46.4 })) }); });
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockReturnValue(pending);
  const select = async (id: string) => act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(id));
  watching = true;
  await select(later.id);
  expect(frames.some(frame => frame.loading || !frame.day)).toBe(false);
  await expandExercise('later-lift');
  expect(copy()).toContain('112.5–117.5 kg');
  await select(first.id);
  expect(frames.find(frame => frame.day === first.id)?.hint).toBe(true);
  await act(async () => finish());
  expect(copy()).toContain('37.5–40 kg');
  expect(frames.every(frame => frame.day && !frame.loading)).toBe(true);
  watching = false;
});

test('133 R2 pending catalog and profile reads keep the week visible and never expose the lower bound', async () => {
  serveBench([benchInterval, {}], { bench_1rm_kg: '133.3' });
  const target = servedPlan.days[0];
  const initial = { ...plan.days[0], id: 'fixed-day', exercises: plan.days[0].exercises.map(exercise => ({
    ...exercise, id: 'fixed-lift', plan_day_id: 'fixed-day',
    sets: exercise.sets.map(set => ({ ...set, id: 'fixed-set', plan_exercise_id: 'fixed-lift' })),
  })) };
  servedPlan.days = [initial, { ...target, day_of_week: 3 }];
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/exercises' || path.endsWith('/onboarding')) await pending;
    return request(path, options);
  });
  await mount();
  const strip = () => renderer.root.findByType(TrainingWeekStrip).props;
  expect(strip().strip.selectedDay.id).toBe(initial.id);
  await act(async () => strip().onSelect(target.id));
  expect(renderer.root.findAllByType(ActivityIndicator)).toHaveLength(0);
  expect(strip().strip.selectedDay.id).toBe(target.id);
  await expandFirst();
  expect(sheetRows()[0].rpeText).toBe('');
  expect(renderer.root.findAllByProps({ testID: 'all-day-row-bench-0' })).toHaveLength(0);
  expect(strip().strip.selectedDay.id).toBe(target.id);
  await act(async () => { finish(); await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(copy()).toContain('110–117.5 kg');
  expect(copy()).toContain('112.5–117.5 kg');
  await benchResult(0);
  expect(logBodies().at(-1)).toMatchObject({ rpe: null, weight_kg: null });
});

test('133 R2 fixed-weight RPE needs no history to display its ordinary row', async () => {
  serveBench([{ ...benchInterval, target_weight: '80' }]);
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockReturnValue(new Promise(() => {}));
  await mount();
  expect(renderer.root.findAllByType(AllDayBody)).toHaveLength(1);
  await expandFirst();
  expect(sheetRows()[0]).toMatchObject({ weightText: '80', rpeText: '7' });
});

test.each(['metadata', 'history'])('133 R2 a hung %s read has a bounded wait and checking never submits the lower bound', async source => {
  serveBench([benchInterval, {}], { bench_1rm_kg: '133.3' });
  let release!: () => void;
  const metadata = new Promise<void>(resolve => { release = resolve; });
  const pending = new Promise<never>(() => {});
  if (source === 'history') jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockReturnValue(pending);
  else {
    const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      if (path === '/exercises' || path.endsWith('/onboarding')) await metadata;
      return request(path, options);
    });
  }
  jest.useFakeTimers();
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>); });
  for (const delay of [50, 50, 50, 3000]) await act(async () => { await jest.advanceTimersByTimeAsync(delay); });
  expect(renderer.root.findAllByType(TrainingWeekStrip)).toHaveLength(1);
  expect(renderer.root.findAllByType(ActivityIndicator)).toHaveLength(0);
  await expandFirst();
  if (source === 'history') expect(copy()).toContain('110–117.5 kg');
  await benchResult(0);
  expect(logBodies().at(-1)).toMatchObject({ rpe: null, weight_kg: null });
  if (source === 'metadata') {
    const ordinary = { testID: 'all-day-weight-bench-1' };
    expect(renderer.root.findAllByProps(ordinary).length).toBeGreaterThan(0);
    await act(async () => { release(); await jest.advanceTimersByTimeAsync(50); });
    expect(renderer.root.findAllByProps(ordinary).length).toBeGreaterThan(0);
    await pressControl(`all-day-exercise-${plan.days[0].exercises[0].id}`);
    await expandFirst();
    expect(copy()).toContain('112.5–117.5 kg');
  }
});

const anotherBenchDay = (dayId = 'next-day', exerciseId = 'next-press') => {
  const first = servedPlan.days[0];
  const exercise = first.exercises[0];
  servedPlan.days.push({ ...first, id: dayId, day_of_week: 3, exercises: [{
    ...exercise, id: exerciseId, plan_day_id: dayId,
    sets: [{ ...exercise.sets.at(-1)!, id: 'next-set', plan_exercise_id: exerciseId, set_number: 1 }],
  }] });
};

const selectBenchDay = async (id: string) => act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(id));
const openNextBench = async () => {
  await selectBenchDay('next-day');
  await expandExercise('next-press');
};

test('133 R2 an estimate recorded seconds after mount is available on the next day immediately', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '46.4' });
  anotherBenchDay();
  await mount();
  await expandFirst();
  await benchInput(0, 'Suggested weight 37.5 to 40 kilograms');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('115'));
  await benchResult(0);
  await openNextBench();
  expect(copy()).toContain('112.5–117.5 kg');
});

const mountOfflineBench = async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  await mount();
  await expandFirst();
  await act(async () => {
    network.mock.calls.forEach(([listener]) => listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]));
  });
};

const storedPresses = (...ids: string[]) => trainingE1RMRepository.replaceHistory(studentId, ids.map((id, index) => ({
  id: `point-${index}`, studentId, exerciseId: plan.days[0].exercises[0].exercise_id,
  setLogId: id, computedAt: new Date(Date.now() - 86400000 + index), e1RMKg: 133.3,
  sourceWeightKg: 115, sourceReps: 3, sourceRPE: 8, confidence: 'normal', origin: 'logged',
})));

test('a stale history response does not restore a six-rep deadlift unchecked offline', async () => {
  serveBench([{}, { load_mode: 'pct', target_rpe: null, target_pct: '75', pct_anchor: 'e1rm' }], { deadlift_1rm_kg: '180' });
  anotherBenchDay();
  serveBenchLogs([{ weight_kg: '157.2', reps: 6 }]);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path === '/exercises' ? { exercises: [{ id: plan.days[0].exercises[0].exercise_id,
      name: 'Deadlift', main_lift_family: 'deadlift', is_competition_lift: true }] } as never : request(path, options));
  await mountOfflineBench();
  expect(sheetRows()[1].weightText).toBe('150');
  await benchResult(0);
  await openNextBench();
  expect(sheetRows()[0].weightText).toBe('135');
  expect((await trainingE1RMRepository.historySnapshot(studentId)).points).toEqual([]);
});

test('133 R2 offline deletion removes both aliases of an extra set across day switches', async () => {
  serveBench([{}], { bench_1rm_kg: '46.4' });
  anotherBenchDay();
  serveBenchLogs([{ set_index: 1 }]);
  await storedPresses('logged-0', `local:extra:${plan.days[0].exercises[0].id}:1`);
  await mountOfflineBench();
  expect(copy()).toContain('112.5–117.5 kg');
  await press(t('student.added.removeSet'));
  await act(async () => {
    jest.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.find(button => button.style === 'destructive')?.onPress?.();
  });
  expect(sheetRows()).toHaveLength(1);
  await openNextBench();
  expect(copy()).toContain('37.5–40 kg');
  await selectBenchDay(plan.days[0].id);
  expect(copy()).toContain('37.5–40 kg');
});

test('133 R2 offline weight edits replace a higher server point on the next day', async () => {
  serveBench([{}, {}]);
  anotherBenchDay();
  serveBenchLogs([{}]);
  await storedPresses('logged-0');
  await mountOfflineBench();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('100'));
  await press('Hide keyboard');
  expect(logBodies()).toEqual([]);
  expect(copy()).toContain('97.5–102.5 kg');
  await openNextBench();
  expect(copy()).toContain('97.5–102.5 kg');
  // The earlier day may disappear from a refreshed plan while the edit is still queued.
  await act(async () => {
    client.setQueryData(['plans', 'detail', plan.id], { ...servedPlan, days: servedPlan.days.slice(1) });
    await new Promise(resolve => setTimeout(resolve, 30));
  });
  expect(copy()).toContain('97.5–102.5 kg');
});

test('133 R2 offline prescribed warmups never become a source on another day', async () => {
  serveBench([{ set_type: 'warmup', target_weight: '115' }, {}], { bench_1rm_kg: '46.4' });
  anotherBenchDay();
  await mountOfflineBench();
  await benchResult(0);
  expect(sheetRows()[0].sourceLog).toMatchObject({ weight_kg: '115', completed: true, rpe: '8' });
  await openNextBench();
  expect(copy()).toContain('37.5–40 kg');
  await act(async () => {
    client.setQueryData(['plans', 'detail', plan.id], { ...servedPlan, days: servedPlan.days.slice(1) });
    await new Promise(resolve => setTimeout(resolve, 30));
  });
  expect(copy()).toContain('37.5–40 kg');
});

test.each<[object, string]>([
  [{ reps: 11 }, '37.5–40 kg'],
  [{ rpe: null }, '37.5–40 kg'],
  [{ weight_kg: '100', rpe: '9' }, '95–100 kg'],
  [{ failed: true }, '37.5–40 kg'],
])('133 R2 newest record %j supersedes all versions of a historic set', async (change, hint) => {
  serveBench([{}], { bench_1rm_kg: '46.4' });
  const slot = { plan_exercise_id: 'previous-exercise', set_index: 0 };
  serveBenchLogs([{ ...slot, ...change }, { ...slot, logged_date: offsetDate(gymDayToday(), -1), logged_at: new Date(Date.now() - 86400000).toISOString() }]);
  await storedPresses('logged-1');
  await mount();
  await expandFirst();
  expect(copy()).toContain(hint);
});

test('133 R2 a student-added set with a local point follows the matching day and exercise only', async () => {
  serveBench([{}], { bench_1rm_kg: '46.4' });
  const exercise = plan.days[0].exercises[0].exercise_id;
  const added = { plan_exercise_id: null, adhoc: true, set_index: 0 };
  serveBenchLogs([{ ...added, plan_day_id: 'prior', weight_kg: '100' }, { ...added, plan_day_id: 'unrelated' }]);
  await storedPresses(`local:added:added:prior:${exercise}:0`);
  await mount();
  await expandFirst();
  expect(copy()).toContain('97.5–102.5 kg');
});

const repeatedBench = () => {
  const first = servedPlan.days[0].exercises[0];
  return { ...first, id: 'repeat', sort_order: 1, sets: [{ ...first.sets[0], id: 'more', plan_exercise_id: 'repeat' }] };
};

test('133 R2 repeating a lift does not increase history reads for the same snapshot', async () => {
  serveBench([{}]);
  await benchHistory();
  await mount();
  const snapshot = await trainingE1RMRepository.historySnapshot(studentId);
  let reads = 0;
  const point = snapshot.points[0];
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockImplementation(async () => {
    reads = 0;
    const sample = Object.defineProperty({ ...point }, 'exerciseId', { get() { reads++; return point.exerciseId; } });
    return { ...snapshot, points: [sample] };
  });
  const updateDay = async (exercises: PlanDetail['days'][number]['exercises']) => {
    reads = 0;
    await act(async () => {
      client.setQueryData(['plans', 'detail', plan.id], { ...servedPlan, days: [{ ...servedPlan.days[0], exercises }] });
      await new Promise(resolve => setTimeout(resolve, 30));
    });
    return reads;
  };
  const first = { ...servedPlan.days[0].exercises[0], notes: 'Bench' };
  const single = await updateDay([first]);
  expect(single).toBeGreaterThan(0);
  expect(await updateDay([first, repeatedBench()])).toBe(single);
  await pressControl('all-day-exercise-repeat');
  expect(copy()).toContain('112.5–117.5 kg');
});

test('133 R2 failed same-day history refresh drops hints to registration and preserves percentage estimates', async () => {
  serveBench([{ load_mode: 'pct', target_rpe: null, target_pct: '75', pct_anchor: 'e1rm' }, {}], { bench_1rm_kg: '46.4' });
  servedPlan.days[0].exercises.push(repeatedBench());
  await storedPresses('past');
  await mount();
  await expandFirst();
  expect(sheetRows()[0].weightText).toBe('97.5');
  expect(copy()).toContain('112.5–117.5 kg');
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockRejectedValue(new Error('read failed'));
  await act(async () => {
    client.setQueryData(['plans', 'detail', plan.id], { ...servedPlan, days: [{ ...servedPlan.days[0], notes: 'updated' }] });
    await new Promise(resolve => setTimeout(resolve, 30));
  });
  expect([sheetRows()[0].weightText, copy().includes('37.5–40 kg')]).toEqual(['97.5', true]);
});

test('133 R2 failed day-switch history refresh forgets old points for ranges', async () => {
  serveBench([{}], { bench_1rm_kg: '46.4' });
  anotherBenchDay();
  await benchHistory();
  await mount();
  await expandFirst();
  expect(copy()).toContain('112.5–117.5 kg');
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockRejectedValue(new Error('read failed'));
  await openNextBench();
  expect(copy()).toContain('37.5–40 kg');
});

test('133 R2 suggested fields edit a restored and copied RIR in its actual unit', async () => {
  serveBench([benchInterval, benchInterval, {}], { bench_1rm_kg: '133.3' });
  serveBenchLogs([{ completed: false, weight_kg: null, rpe: null, actual_rir: 2 }]);
  await mount();
  await expandFirst();
  expect(copy()).toContain('RIR');
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('training.explainer.rir.help') }).length).toBeGreaterThan(0);
  await benchInput(0, 'rir');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rir');
  await press('RIR 3');
  await press('Fill down');
  await benchInput(1, 'rir');
  expect(renderer.root.findByType(NumberPad).props).toMatchObject({ field: 'rir', initialValue: '3' });
  await press('RIR 1');
  await benchResult(1);
  expect(logBodies().at(-1)).toMatchObject({ set_index: 1, rpe: null, actual_rir: 1 });
  await benchInput(0, 'rir');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(''));
  expect(renderer.root.findByType(NumberPad).props.field).toBe('rpe');
  await press('Hide keyboard');
  await benchInput(0, 'rpe');
  expect(renderer.root.findByType(NumberPad).props).toMatchObject({ field: 'rpe', initialValue: '' });
});

test('133 R2 the demo chat quotes the exact squat shown in the workout', async () => {
  const previous = process.env.EXPO_PUBLIC_DEMO_RPE_RANGE;
  try {
    process.env.EXPO_PUBLIC_DEMO_RPE_RANGE = '1';
    const seed = buildDemoSeed(gymDayToday());
    resetDemoBackend();
    useSessionStore.setState({ user: seed.user });
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      const response = await demoResponse(path, options);
      const body = JSON.parse(await response.text());
      return (options?.schema ? options.schema.parse(body) : body) as never;
    });
    await mount();
    const squat = renderer.root.findByType(AllDayBody).props.sheet.exercises[2];
    await pressControl(`all-day-exercise-${squat.exercise.id}`);
    const row = squat.rows[0];
    expect(row.weightText).toBe('140');
    const message = seed.messages.find(item => item.set_ref)!;
    expect(message.set_ref).toMatchObject({ plan_set_id: row.stableSetId, weight_kg: row.weightText,
      exercise_name: seed.exercises.find(item => item.id === row.exercise.exercise_id)!.name,
      set_total: squat.rows.length, reps: row.planSet.target_reps, rpe: row.planSet.target_rpe });
    expect(message.body).toContain('140kg×5 @RPE8');
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_DEMO_RPE_RANGE;
    else process.env.EXPO_PUBLIC_DEMO_RPE_RANGE = previous;
    resetDemoBackend();
  }
});

test('133 R2 a known variation keeps its ordinary interval even with history still pending', async () => {
  serveBench([benchInterval]);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path === '/exercises' ? { exercises: [{ id: plan.days[0].exercises[0].exercise_id, name: 'Paused bench',
      exercise_type: 'variation', main_lift_family: 'bench', is_competition_lift: false }] } as never : request(path, options));
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockReturnValue(new Promise(() => {}));
  await mount();
  expect(renderer.root.findAllByType(AllDayBody)).toHaveLength(1);
  await expandFirst();
  expect(sheetRows()[0].rpeText).toBe('7');
});

test('133 R2 after a failed initial read a successful log still updates the legacy percentage base', async () => {
  serveBench([{}, { load_mode: 'pct', target_rpe: null, target_pct: '75', pct_anchor: 'e1rm' }], { bench_1rm_kg: '46.4' });
  const read = jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockRejectedValue(new Error('read failed'));
  await mount();
  await expandFirst();
  expect(sheetRows()[1].weightText).toBe('32.5');
  read.mockRestore();
  await benchInput(0, 'Suggested weight 37.5 to 40 kilograms');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('115'));
  await benchResult(0);
  expect(sheetRows()[1].weightText).toBe('97.5');
});

test('133 R3 the first recorded estimate reaches an already opened day on its first frame', async () => {
  serveBench([{}, benchInterval]);
  anotherBenchDay();
  await mount();
  await openNextBench();
  expect(sheetRows()[0].rpeText).toBe('7');
  await selectBenchDay(servedPlan.days[0].id);
  await expandFirst();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('115'));
  await benchResult(0);
  jest.spyOn(trainingE1RMRepository, 'historySnapshot').mockReturnValue(new Promise(() => {}));
  await selectBenchDay('next-day');
  expect(sheetRows()[0].rpeText).toBe('');
  expect(copy()).toContain('107.5–117.5 kg');
});

test('133 R3 a known variation keeps its RPE lower bound while only the profile is pending', async () => {
  serveBench([benchInterval]);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/onboarding')) return new Promise(() => {});
    return path === '/exercises' ? { exercises: [{ id: plan.days[0].exercises[0].exercise_id, name: 'Paused bench',
      exercise_type: 'variation', main_lift_family: 'bench', is_competition_lift: false }] } as never : request(path, options);
  });
  await mount();
  expect(renderer.root.findAllByType(AllDayBody)).toHaveLength(1);
  await expandFirst();
  expect(sheetRows()[0].rpeText).toBe('7');
});

test('133 R3 checking a set after a timed-out catalog brings the hints back', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '133.3' });
  let release!: () => void;
  const catalog = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/exercises') await catalog;
    return request(path, options);
  });
  jest.useFakeTimers();
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>); });
  for (const delay of [50, 50, 50, 3000]) await act(async () => { await jest.advanceTimersByTimeAsync(delay); });
  await expandFirst();
  await act(async () => { release(); await jest.advanceTimersByTimeAsync(50); });
  expect(copy()).not.toContain('112.5–117.5 kg');
  await benchResult(0);
  await act(async () => { await jest.advanceTimersByTimeAsync(50); });
  expect(copy()).toContain('112.5–117.5 kg');
});

test('133 R4 switching days while the first set is still saving uses it at once', async () => {
  serveBench([{}, benchInterval]);
  anotherBenchDay();
  await mount();
  await openNextBench();
  await selectBenchDay(servedPlan.days[0].id);
  await expandFirst();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('115'));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const write = jest.mocked(AsyncStorage.setItem).getMockImplementation() ?? AsyncStorage.setItem.bind(AsyncStorage);
  const slow = jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (...args) => { await gate; return write(...args); });
  const save = renderer.root.findByType(AllDayBody).props;
  await act(async () => { save.onResult(sheetRows()[0]); });
  await selectBenchDay('next-day');
  expect(sheetRows()[0].rpeText).toBe('');
  expect(copy()).toContain('107.5–117.5 kg');
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 30)); });
  slow.mockImplementation(write);
});

test('133 R4 a set that finishes saving after a day switch leaves that day’s percentage base alone', async () => {
  serveBench([{}, { load_mode: 'pct', target_rpe: null, target_pct: '75', pct_anchor: 'e1rm' }], { bench_1rm_kg: '120' });
  anotherBenchDay();
  await storedPresses('earlier');
  await mount();
  await expandFirst();
  await benchInput(0, 'Suggested weight 112.5 to 117.5 kilograms');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('115'));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const read = trainingE1RMRepository.fetchHistory.bind(trainingE1RMRepository);
  jest.spyOn(trainingE1RMRepository, 'fetchHistory').mockImplementation(async (...args) => { await gate; return read(...args); });
  const save = renderer.root.findByType(AllDayBody).props;
  await act(async () => { save.onResult(sheetRows()[0]); });
  await openNextBench();
  expect(sheetRows()[0].weightText).toBe('97.5');
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(sheetRows()[0].weightText).toBe('97.5');
});

test('133 R4 correcting a completed set after a timed-out catalog brings the hints back', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '133.3' });
  serveBenchLogs([{}]);
  let release!: () => void;
  const catalog = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/exercises') await catalog;
    return request(path, options);
  });
  jest.useFakeTimers();
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>); });
  for (const delay of [50, 50, 50, 3000]) await act(async () => { await jest.advanceTimersByTimeAsync(delay); });
  await expandFirst();
  await act(async () => { release(); await jest.advanceTimersByTimeAsync(50); });
  expect(copy()).not.toContain('112.5–117.5 kg');
  await press('Edit set 1');
  await act(async () => { renderer.root.findByType(NumberPad).props.onChangeText('100'); await jest.advanceTimersByTimeAsync(50); });
  expect(copy()).toContain('97.5–102.5 kg');
});

test('133 R5 an offline typo on a stored set is judged again like a new one', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '46.4' });
  serveBenchLogs([{ weight_kg: '100' }]);
  anotherBenchDay();
  await trainingE1RMRepository.replaceHistory(studentId, ['logged-0', 'elsewhere'].map((id, index) => ({
    id: `point-${index}`, studentId, exerciseId: plan.days[0].exercises[0].exercise_id, setLogId: id,
    computedAt: new Date(Date.now() - 86400000 + index), e1RMKg: 100 / 0.863, sourceWeightKg: 100, sourceReps: 3,
    sourceRPE: 8, confidence: 'normal', origin: 'logged',
  })));
  await mountOfflineBench();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('180'));
  await press('Hide keyboard');
  await openNextBench();
  expect(copy()).toContain('97.5–102.5 kg');
});

test('133 R5 correcting a synced typo clears its low confidence', async () => {
  serveBench([{}, {}], { bench_1rm_kg: '120' });
  serveBenchLogs([{ weight_kg: '180' }]);
  anotherBenchDay();
  await trainingE1RMRepository.replaceHistory(studentId, [{
    id: 'typo', studentId, exerciseId: plan.days[0].exercises[0].exercise_id, setLogId: 'logged-0',
    computedAt: new Date(Date.now() - 86400000), e1RMKg: 180 / 0.863, sourceWeightKg: 180, sourceReps: 3,
    sourceRPE: 8, confidence: 'low', origin: 'logged',
  }]);
  await mountOfflineBench();
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('80'));
  await press('Hide keyboard');
  await openNextBench();
  expect(copy()).toContain('77.5–82.5 kg');
});

test('133 R5 a coach calibration is judged against the value it replaces', async () => {
  serveBench([{}, {}, {}], { bench_1rm_kg: '46.4' });
  serveBenchLogs([{ weight_kg: '100', coach_rpe: '7' }, { weight_kg: '85', rpe: '7' }]);
  anotherBenchDay();
  await trainingE1RMRepository.replaceHistory(studentId, ([[100, 8, 0.863], [85, 7, 0.837]] as const).map(([weight, rpe, share], index) => ({
    id: `point-${index}`, studentId, exerciseId: plan.days[0].exercises[0].exercise_id, setLogId: `logged-${index}`,
    computedAt: new Date(Date.now() - 86400000 + index), e1RMKg: weight / share, sourceWeightKg: weight, sourceReps: 3,
    sourceRPE: rpe, confidence: 'normal', origin: 'logged',
  })));
  await mount();
  await openNextBench();
  expect(copy()).toContain('100–105 kg');
});

test('134 open current once, collapse survives refresh and summary replaces set rows', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  const open = (id: string) => control(`all-day-exercise-${id}`).props.accessibilityState.expanded;
  expect(open(first.id)).toBe(true);
  expect(open(second.id)).toBe(false);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: `all-day-summary-${first.id}-0` })).toHaveLength(0);
  await pressControl(`all-day-exercise-${first.id}`);
  await act(async () => renderer.root.findAllByType(ScrollView)[0].props.refreshControl.props.onRefresh());
  expect(open(first.id)).toBe(false);
  expect(renderer.root.findAllByProps({ testID: `all-day-summary-${first.id}-0` }).length).toBeGreaterThan(0);
});

test('134 tap asks before writing and back discards the checkbox', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  await mount();
  const finish = "Finish today's workout, 0 of 1 set done";
  await press(finish);
  expect(renderer.root.findByProps({ testID: 'finish-confirmation' }).props.animationType).toBe('none');
  expect(copy()).toContain('No sets checked off today');
  expect(copy()).toContain('Mark the only set as done?');
  await press("Always mark all done");
  await act(async () => renderer.root.findByProps({ testID: 'finish-confirmation' }).props.onRequestClose());
  await press(finish);
  expect(renderer.root.findAllByProps({ accessibilityLabel: "Always mark all done" })[0].props.accessibilityState.checked).toBe(false);
  await press('Keep training');
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log' || path.endsWith('/complete'))).toEqual([]);
});

test('134 clearing a set after a whole-exercise check retreats from full progress', async () => {
  const { first } = serveTwoExercises();
  await mount();
  await pressControl(`all-day-check-${first.id}`);
  await expandFirst();
  await pressControl(`all-day-result-${first.sets[0].id}`);
  await pressControl(`all-day-result-${first.sets[0].id}`);
  expect(control(`all-day-check-${first.id}`).props.accessibilityState.checked).toBe(false);
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 2');
});

test('134 partial finish writes immediately, prevents duplicate requests and shows reward after fill', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { first } = serveTwoExercises();
  await mount();
  await pressControl(`all-day-result-${first.sets[0].id}`);
  await pressControl('finish-workout');
  expect(renderer.root.findByProps({ testID: 'finish-confirmation' }).props.animationType).toBe('fade');
  expect(copy()).toContain('1 set not checked off');
  expect(copy()).not.toContain('Mark the remaining set as done?');
  expect(copy()).toContain('Do later');
  await press("Always mark all done");
  const confirm = renderer.root.findAllByProps({ accessibilityLabel: 'Mark all done' })[0];
  const requests = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(requests()).toHaveLength(0);
  await act(async () => { confirm.props.onPress(); confirm.props.onPress(); });
  expect(requests()).toHaveLength(1);
  expect(requests()[0][1]?.body).toMatchObject({ fill_remaining: true });
  expect(control('finish-workout').props.disabled).toBe(true);
  expect(control('finish-workout').props.accessibilityLabel).toContain('2 of 2');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 530)); });
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(1);
  await act(async () => renderer.unmount());
  client.clear();
  serveTwoExercises();
  await mount();
  await pressControl('finish-workout');
  expect(renderer.root.findAllByProps({ testID: 'finish-confirmation' })).toHaveLength(0);
  expect(requests()).toHaveLength(2);
});

test('134 a coach warmup counts toward the dock, confirmation and automatic completion together', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const [warmup, working] = await mountRestSets('main_lift', [{ set_type: 'warmup' }, 120]);
  const completions = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  const progress = () => control('finish-workout').props.accessibilityLabel;
  expect(progress()).toContain('0 of 2 sets done');
  await working();
  expect(progress()).toContain('1 of 2 sets done');
  expect(completions()).toHaveLength(0);
  await pressControl('finish-workout');
  expect(copy()).toContain('1 set not checked off');
  await press('Keep training');
  expect(completions()).toHaveLength(0);
  await warmup();
  expect(progress()).toContain('2 of 2 sets done');
  expect(completions()).toHaveLength(1);
  expect(renderer.root.findAllByProps({ testID: 'finish-confirmation' })).toHaveLength(0);
});

test('134 automatic completion writes immediately and bypasses confirmation while the button fills', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  await mount();
  await pressControl(`all-day-result-${plan.days[0].exercises[0].sets[0].id}`);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(1);
  expect(renderer.root.findAllByProps({ testID: 'finish-confirmation' })).toHaveLength(0);
  expect(control('finish-workout').props.disabled).toBe(true);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 540)); });
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(1);
});

test('134 checking advances through repeated names, unchecking reopens its saved rows and the last check closes', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  const open = (id: string) => control(`all-day-exercise-${id}`).props.accessibilityState.expanded;
  const check = (id: string) => pressControl(`all-day-check-${id}`);
  expect(renderer.root.findAllByProps({ testID: `all-day-name-${second.id}` })).toHaveLength(0);
  await check(first.id);
  expect([open(first.id), open(second.id)]).toEqual([false, true]);
  await check(first.id);
  expect([open(first.id), open(second.id)]).toEqual([true, false]);
  expect(sheetRows()[0].status).toBe('complete');
  expect(control(`all-day-exercise-${first.id}`).props.accessibilityLabel).toContain('1 of 1');
  await check(first.id);
  await check(second.id);
  expect([open(first.id), open(second.id)]).toEqual([false, false]);
});

test('134 switches days and returns to the first unfinished exercise, without opening an editor', async () => {
  const { first, second } = serveTwoExercises();
  const firstDay = servedPlan.days[0];
  servedPlan.days.push({ ...firstDay, id: 'next-day', day_of_week: 3, exercises: [
    { ...first, id: 'other', plan_day_id: 'next-day', sets: [{ ...first.sets[0], id: 'other-set', plan_exercise_id: 'other' }] },
  ] });
  await mount();
  await pressControl(`all-day-result-${first.sets[0].id}`);
  expect(control(`all-day-exercise-${first.id}`).props.accessibilityState.expanded).toBe(true);
  await selectBenchDay('next-day');
  expect(control('all-day-exercise-other').props.accessibilityState.expanded).toBe(true);
  await selectBenchDay(firstDay.id);
  expect(control(`all-day-exercise-${first.id}`).props.accessibilityState.expanded).toBe(false);
  expect(control(`all-day-exercise-${second.id}`).props.accessibilityState.expanded).toBe(true);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

function blockNextSetSave() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const enqueue = SetSyncQueue.prototype.enqueue;
  jest.spyOn(SetSyncQueue.prototype, 'enqueue').mockImplementationOnce(async function (this: SetSyncQueue, input) {
    await wait;
    return enqueue.call(this, input);
  });
  return release;
}

test('134R1 finish waits for the queued 90 kg extra set without replaying 80 kg', async () => {
  await AsyncStorage.setItem('meetpr.finish-reminder.v2.' + studentId, 'false');
  await mount();
  await press('＋ Add set');
  expect(sheetRows()[1].weightText).toBe('80');
  const release = blockNextSetSave();
  await press('9'); await press('0'); await press('Hide keyboard');
  await pressControl('finish-workout');
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log');
  expect(writes.map(([, options]) => (options?.body as { weight_kg: string }).weight_kg)).toEqual(['9', '90']);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(1);
});

const exerciseFill = (id: string) => renderer.root.findByProps({ testID: 'exercise-bar-' + id }).findAllByType(View)
  .map(node => StyleSheet.flatten(node.props.style)).find(style => style?.position === 'absolute');

test('134R11 checked exercise turns green while height waits for saved sets', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const [first] = await mountRestSets('main_lift', [120, 120]);
  await first();
  const release = blockNextSetSave();
  const id = plan.days[0].exercises[0].id;
  await pressControl('all-day-check-' + id);
  const bar = () => exerciseFill(id);
  expect(bar().backgroundColor).toBe(resolveColors('light').success);
  expect(bar().height).toBe('50%');
  await act(async () => release());
  expect(bar().height).toBe('100%');
});

function recordedSet(exercise = plan.days[0].exercises[0]) {
  return { id: '90000000-0000-4000-8000-000000000001', student_id: studentId, plan_exercise_id: exercise.id,
    exercise_id: exercise.exercise_id, set_index: 0, weight_kg: '80', reps: 5, rpe: null, completed: true, failed: false,
    assumed: false, adhoc: false, logged_date: gymDayToday(), logged_at: new Date().toISOString() };
}

test.each(['slow', 'failed', 'snapshot', 'snapshot loading', 'snapshot only'])('134R2 undo removes only system fills while set refresh is %s', async mode => {
  const { first, second } = serveTwoExercises();
  const day = servedPlan.days[0];
  servedPlan = { ...servedPlan, days: [{ ...day, completed_at: new Date().toISOString() }] };
  const logs = [recordedSet(first), { ...recordedSet(second), id: '90000000-0000-4000-8000-000000000002', assumed: true, filled_by: 'hold' as const }];
  if (mode.startsWith('snapshot')) await saveWorkoutSnapshot(studentId, servedPlan, logs);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let undone = false;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete') && options?.method === 'DELETE') {
      undone = true;
      servedPlan = { ...servedPlan, days: [day] };
      return undefined as never;
    }
    if (mode === 'snapshot only' && !undone && path === '/plans/' + plan.id) return new Promise<never>(() => {});
    if (path.includes('/sets?')) {
      if (mode === 'snapshot loading' || mode === 'snapshot only') return new Promise<never>(() => {});
      if (mode === 'snapshot') throw new Error('offline');
      if (!undone) return { logs } as never;
      if (mode === 'failed') throw new Error('offline');
      return new Promise<never>(() => {});
    }
    return original(path, options);
  });
  await mount();
  await press(t('student.todayWorkoutScreen.copy023'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(control('finish-workout').props.accessibilityLabel).toContain('1 of 2 sets done');
  expect(sheetRows()[0].sourceLog?.id).toBe(logs[0].id);
  await pressControl('finish-workout');
  expect(copy()).toContain('1 set not checked off');
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(1);
});

test('134R3 leaving during fill keeps the D1 reward and review on D1', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const day = plan.days[0];
  const next = { ...day, id: 'next-day', day_of_week: 3, exercises: [{ ...day.exercises[0], id: 'other', plan_day_id: 'next-day' }] };
  servedPlan = { ...plan, days: [day, next] };
  await mount();
  const cleanups: (() => void)[] = [];
  await act(async () => {
    for (const [focus] of [...jest.mocked(useFocusEffect).mock.calls]) {
      const cleanup = focus();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
  });
  await press('Complete set 1');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await act(async () => { cleanups.forEach(blur => blur()); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  const flow = renderer.root.findByType(WorkoutCompletionFlowView);
  expect(flow.props.dayId).toBe(day.id);
  expect(flow.props.presentation.weekCode).toBe('W1D1');
  await act(async () => flow.props.onFinish({}));
  expect(await readReview(studentId, day.id)).toMatchObject({ reflection: {} });
  expect(await readReview(studentId, next.id)).toBeNull();
});

test.each(['untouched', 'collapsed', 'expanded', 'edited', 'checking'])('134R8 reconcile snapshot expansion once after server logs arrive (%s)', async action => {
  const { first, second } = serveTwoExercises();
  await saveWorkoutSnapshot(studentId, servedPlan, []);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('/sets?')) {
      await wait;
      return { logs: [recordedSet(action === 'expanded' ? second : first)] } as never;
    }
    return request(path, options);
  });
  await mount();
  const open = () => [first, second].map(ex => control('all-day-exercise-' + ex.id).props.accessibilityState.expanded);
  expect(open()).toEqual([true, false]);
  const releaseSave = action === 'checking' ? blockNextSetSave() : undefined;
  if (releaseSave) await pressControl('all-day-check-' + first.id);
  if (action === 'expanded') await expandExercise(second.id);
  if (action === 'collapsed') await pressControl('all-day-exercise-' + first.id);
  if (action === 'edited') {
    await press('Edit set 1');
    await press('9');
    await press('Hide keyboard');
  }
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(control('finish-workout').props.accessibilityLabel).toContain('1 of 2 sets done');
  expect(open()).toEqual([action === 'edited' || action === 'checking', action === 'untouched' || action === 'expanded']);
  if (releaseSave) {
    await act(async () => releaseSave());
    expect(open()).toEqual([false, true]);
  }
});

test('134R2 undo clears the prescription fill before the plan refetch resolves', async () => {
  const day = plan.days[0];
  const ex = day.exercises[0];
  servedPlan = { ...plan, days: [{ ...day, completed_at: new Date().toISOString(), exercises: [
    { ...ex, sets: [{ ...ex.sets[0], filled_by: 'silent' }] },
  ] }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let undone = false;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete') && options?.method === 'DELETE') {
      undone = true;
      return undefined as never;
    }
    if (undone && path === '/plans/' + plan.id) return new Promise<never>(() => {});
    return original(path, options);
  });
  await mount();
  expect(sheetRows()[0].status).toBe('complete');
  await press(t('student.todayWorkoutScreen.copy023'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 1 set done');
});

test('134R11 an added exercise without prescriptions fills on the whole-exercise check', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  await mount();
  await act(async () => renderer.root.findByType(AllDayBody).props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onConfirm(['60000000-0000-4000-8000-000000000009']));
  const id = renderer.root.findByType(AllDayBody).props.sheet.exercises.at(-1).exercise.id;
  expect(exerciseFill(id).height).toBe('0%');
  await pressControl('all-day-check-' + id);
  expect(exerciseFill(id)).toMatchObject({ height: '100%', backgroundColor: resolveColors('light').success });
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 1 set done');
});

function serveFinishDays(week = 1) {
  const day = plan.days[0];
  const ex = day.exercises[0];
  const id = '40000000-0000-4000-8000-000000000002';
  const exerciseId = '50000000-0000-4000-8000-000000000002';
  const next = { ...day, id, week_number: week, day_of_week: 3, exercises: [
    { ...ex, id: exerciseId, plan_day_id: id, sets: [{ ...ex.sets[0], id: '70000000-0000-4000-8000-000000000002', plan_exercise_id: exerciseId }] },
  ] };
  servedPlan = { ...plan, days: [day, next] };
  return { day, next };
}

test.each(['strip', 'week'])('134F1 queued finish cannot switch via %s or write the other day’s extra set', async via => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  if (via === 'strip') await AsyncStorage.setItem('meetpr.finish-reminder.v2.' + studentId, 'false');
  const { day, next } = serveFinishDays(via === 'strip' ? 1 : 2);
  await mount();
  await selectBenchDay(next.id);
  await press('＋ Add set'); await press('Hide keyboard');
  expect(sheetRows()[1]).toMatchObject({ kind: 'extra', status: 'pending' });
  await selectBenchDay(day.id);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const remove = jest.spyOn(trainingE1RMRepository, 'removeSetLog').mockImplementationOnce(async () => { await wait; });
  await act(async () => renderer.root.findByType(AllDayBody).props.onSave({ ...sheetRows()[0], weightText: '90' }));
  expect(remove).toHaveBeenCalled();
  await pressControl('finish-workout');
  if (via === 'week') await press('Mark all done');
  if (via === 'strip') await selectBenchDay(next.id);
  else await press('Next week');
  const selected = renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id;
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(logBodies()).toEqual([expect.objectContaining({ plan_exercise_id: day.exercises[0].id, weight_kg: '90' })]);
  expect(selected).toBe(day.id);
  const completions = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(completions).toHaveLength(1);
  expect(completions[0][0]).toContain(day.id);
  expect(completions[0][1]?.body).toMatchObject({ fill_remaining: true, fill: [{ plan_exercise_id: day.exercises[0].id, weight_kg: '90' }] });
});

test.each(['strip', 'video notification', 'chat'])('134F1 automatic completion keeps the D1 reward during a D2 jump via %s', async via => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { day, next } = serveFinishDays();
  await mount();
  await press('Complete set 1');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  try {
    if (via === 'strip') await selectBenchDay(next.id);
    else if (via === 'video notification') await act(async () => useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId: next.id } }));
    else await act(async () => useStudentTabsStore.getState().handoffTraining({ plan: servedPlan, dayID: next.id, existingLogs: [] }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
    const flow = renderer.root.findByType(WorkoutCompletionFlowView);
    expect(flow.props.dayId).toBe(day.id);
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(day.id);
    await act(async () => flow.props.onFinish({}));
    expect(await readReview(studentId, day.id)).toMatchObject({ reflection: {} });
    expect(await readReview(studentId, next.id)).toBeNull();
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(via === 'strip' ? day.id : next.id);
  } finally {
    act(() => useStudentTabsStore.setState({ trainingHandoff: null, videoNotificationDay: null }));
  }
});

test('134F1 rows belonging to a different day abort finish with the existing save error', async () => {
  const { day, next } = serveFinishDays();
  servedPlan = { ...plan, days: [{ ...day, exercises: next.exercises }] };
  await mount();
  await press('＋ Add set'); await press('Hide keyboard');
  await tapFinish();
  expect(logBodies()).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
  expect(Alert.alert).toHaveBeenCalledWith(
    t('student.setEntrySheet.copy010'),
    t('student.todayWorkoutViewModelRecordingError.copy004'),
    [expect.objectContaining({ onPress: expect.any(Function) })],
    expect.objectContaining({ onDismiss: expect.any(Function) }),
  );
});

test.each([false, true])('134C1 leaving D1 while it syncs cancels its finish, and a later finish sends only the latest weight (reduced motion: %s)', async reduced => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
  const { day, next } = serveFinishDays();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') await wait;
    return request(path, options);
  });
  const send = SetSyncQueue.prototype.sendNow;
  const sending = jest.spyOn(SetSyncQueue.prototype, 'sendNow').mockImplementation(async function (this: SetSyncQueue, ...args) {
    await wait;
    return send.apply(this, args);
  });
  await mount();
  await act(async () => renderer.root.findByType(AllDayBody).props.onSave({ ...sheetRows()[0], weightText: '90' }));
  await pressControl('finish-workout');
  await press('Mark all done');
  const selected = () => renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id;
  const completions = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  try {
    expect(sending).toHaveBeenCalledWith(day.id, false);
    if (!reduced) {
      await selectBenchDay(next.id);
      expect(selected()).toBe(day.id);
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
    }
    await selectBenchDay(next.id);
    expect(selected()).toBe(next.id);
    expect(completions()).toHaveLength(0);
  } finally {
    await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  }
  // Leaving cancels the finish, as before. Nothing may arrive late for D1 or show up on D2.
  expect(completions()).toHaveLength(0);
  expect(selected()).toBe(next.id);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await selectBenchDay(day.id);
  await act(async () => renderer.root.findByType(AllDayBody).props.onSave({ ...sheetRows()[0], weightText: '100' }));
  await pressControl('finish-workout');
  await press('Mark all done');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(completions()).toHaveLength(1);
  expect(completions()[0][0]).toContain(day.id);
  expect(completions()[0][1]?.body).toMatchObject({ fill: [{ plan_exercise_id: day.exercises[0].id, weight_kg: '100' }] });
});

test('134C2 an edit made while an earlier added set saves is not replayed with its old weight', async () => {
  await AsyncStorage.setItem('meetpr.finish-reminder.v2.' + studentId, 'false');
  await mount();
  await press('＋ Add set'); await press('Hide keyboard');
  await press('＋ Add set'); await press('Hide keyboard');
  const [, first, second] = sheetRows();
  const release = blockNextSetSave();
  await pressControl('finish-workout');
  await act(async () => { void renderer.root.findByType(AllDayBody).props.onSave({ ...second, weightText: '90' }); });
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  const writes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')
    .map(([, options]) => options?.body as { set_index: number; weight_kg: string; completed: boolean });
  const last = (row: typeof first) => writes.filter(write => write.set_index === row.setIndex).at(-1);
  expect(last(first)).toMatchObject({ weight_kg: '80', completed: true });
  expect(last(second)).toMatchObject({ weight_kg: '90', completed: true });
});

test('134C4 sets cannot be added while a finish is being saved', async () => {
  await AsyncStorage.setItem('meetpr.finish-reminder.v2.' + studentId, 'false');
  await mount();
  await press('＋ Add set'); await press('Hide keyboard');
  const first = sheetRows()[1];
  // Hold the first save after its row is recorded, while its estimate is still being stored.
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const record = e1rmLive.recordTrainingSetE1RM;
  const held = jest.spyOn(e1rmLive, 'recordTrainingSetE1RM').mockImplementation(async input => { await wait; return record(input); });
  await pressControl('finish-workout');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(held).toHaveBeenCalledTimes(1);
  await press('＋ Add set');
  expect(sheetRows()).toHaveLength(2);
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 80)); });
  const indexes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')
    .map(([, options]) => (options?.body as { set_index: number }).set_index);
  expect(new Set(indexes)).toEqual(new Set([first.setIndex]));
  expect(sheetRows()).toHaveLength(2);
  held.mockRestore();
});

test('134C6 sets cannot be added or removed while an earlier save still blocks the finish', async () => {
  await AsyncStorage.setItem('meetpr.finish-reminder.v2.' + studentId, 'false');
  await mount();
  await press('＋ Add set'); await press('Hide keyboard');
  const first = sheetRows()[1];
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const record = e1rmLive.recordTrainingSetE1RM;
  const held = jest.spyOn(e1rmLive, 'recordTrainingSetE1RM').mockImplementation(async input => { await wait; return record(input); });
  await act(async () => { renderer.root.findByType(AllDayBody).props.onResult(first); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(held).toHaveBeenCalledTimes(1);
  await pressControl('finish-workout');
  await press('＋ Add set');
  expect(sheetRows()).toHaveLength(2);
  jest.mocked(Alert.alert).mockClear();
  await act(async () => { renderer.root.findByType(AllDayBody).props.onRemoveSet(sheetRows()[1]); });
  expect(Alert.alert).not.toHaveBeenCalled();
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 80)); });
  const indexes = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')
    .map(([, options]) => (options?.body as { set_index: number }).set_index);
  expect(new Set(indexes)).toEqual(new Set([first.setIndex]));
  expect(sheetRows()).toHaveLength(2);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(1);
  held.mockRestore();
});

test('134C3 a completion that fails after leaving the day is still reported', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { day, next } = serveFinishDays();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (!path.endsWith('/complete')) return request(path, options);
    await wait;
    throw new ApiError('backend', 'unavailable', { status: 503 });
  });
  await mount();
  await pressControl('finish-workout');
  await press('Mark all done');
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  await selectBenchDay(next.id);
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(next.id);
  expect(alert).not.toHaveBeenCalled();
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(alert).toHaveBeenCalledTimes(1);
  await selectBenchDay(day.id);
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
});

test.each(['video notification', 'chat'])('134F1 local finish failure resumes a deferred %s jump', async via => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const { day, next } = serveFinishDays();
  await mount();
  await press('＋ Add set'); await press('Hide keyboard');
  let reject!: (error: Error) => void;
  const blocked = new Promise<never>((_, fail) => { reject = fail; });
  const enqueue = jest.spyOn(SetSyncQueue.prototype, 'enqueue').mockReturnValueOnce(blocked);
  await pressControl('finish-workout');
  await press('Mark all done');
  expect(enqueue).toHaveBeenCalled();
  try {
    if (via === 'video notification') await act(async () => useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId: next.id } }));
    else await act(async () => useStudentTabsStore.getState().handoffTraining({ plan: servedPlan, dayID: next.id, existingLogs: [] }));
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(day.id);
    await act(async () => reject(new Error('Local write failed')));
    expect(Alert.alert).toHaveBeenCalled();
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(next.id);
    expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
  } finally {
    act(() => useStudentTabsStore.setState({ trainingHandoff: null, videoNotificationDay: null }));
  }
});

test('134F1 closing the D1 reward resumes a deferred jump before the completion response', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const { day, next } = serveFinishDays();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete')) await wait;
    return request(path, options);
  });
  await mount();
  await pressControl('finish-workout');
  await press('Mark all done');
  try {
    const flow = renderer.root.findByType(WorkoutCompletionFlowView);
    expect(flow.props.dayId).toBe(day.id);
    expect(flow.props.sending).toBe(true);
    await act(async () => useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId: next.id } }));
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(day.id);
    await act(async () => flow.props.onFinish({}));
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(next.id);
    expect(await readReview(studentId, day.id)).toMatchObject({ reflection: {} });
    expect(await readReview(studentId, next.id)).toBeNull();
  } finally {
    await act(async () => { useStudentTabsStore.setState({ videoNotificationDay: null }); release(); });
  }
});

test('135 upgrading with the old opt-out asks again and zero results cannot be left for later', async () => {
  const old = 'meetpr.finish-reminder.v1.' + studentId;
  await AsyncStorage.setItem(old, 'false');
  await mount();
  await pressControl('finish-workout');
  expect(copy()).toContain('Mark the only set as done?');
  expect(copy()).not.toContain('Do later');
  await press('Always mark all done');
  await press('Keep training');
  expect(await AsyncStorage.getItem(old)).toBe('false');
  expect(await AsyncStorage.getItem('meetpr.finish-reminder.v2.' + studentId)).toBeNull();
});

test('135 Do later skips extra sets and empty warmups, sends no fill, and rewards actual progress immediately', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { first, second } = serveTwoExercises();
  await mount();
  await pressControl('all-day-result-' + first.sets[0].id);
  await press('＋ Add set'); await press('Hide keyboard');
  await press('Add warm-up set'); await press('Hide keyboard');
  const before = logBodies();
  await pressControl('finish-workout');
  await press('Always mark all done');
  await press('Do later');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
  const requests = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(requests).toHaveLength(1);
  expect(requests[0][1]?.body).toBeUndefined();
  expect(logBodies()).toEqual(before);
  expect(await AsyncStorage.getItem('meetpr.finish-reminder.v2.' + studentId)).toBeNull();
  expect(sheetRows().map(row => [row.kind, row.status])).toEqual([['warmup', 'pending'], [undefined, 'complete'], ['extra', 'pending']]);
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[1].rows[0].status).toBe('pending');
  const reward = renderer.root.findByType(WorkoutCompletionFlowView);
  expect(reward.props.presentation).toMatchObject({ completedSuccessfulSets: 1, totalPlannedSets: 2, setCompletionLabel: '1 set to do later' });
  await act(async () => reward.props.onFinish({}));
  for (const exercise of [first, second]) expect(control('all-day-exercise-' + exercise.id).props.accessibilityState.expanded).toBe(false);
});

const pastWorkout = (source: 'manual' | 'silent' | 'backfill' = 'manual') => {
  const old = { ...servedPlan.days[0], completed_at: '2026-09-07T12:00:00Z', completion_source: source };
  servedPlan = { ...servedPlan, days: [old, { ...old, completed_at: null, completion_source: null, id: 'next', day_of_week: 4, exercises: [] }] };
  return old;
};

test.each(['hold', 'silent'] as const)('135 R2 #1 %s uses the right values for review and same-day RPE edits before logs refresh', async source => {
  const day = plan.days[0];
  const exercise = day.exercises[0];
  const set = { ...exercise.sets[0], filled_by: source };
  servedPlan = { ...plan, days: [{ ...day, completed_at: new Date().toISOString(),
    completion_source: source === 'hold' ? 'manual' : 'silent', exercises: [{ ...exercise, sets: [set] }] }] };
  serveBenchLogs([{ completed: false, weight_kg: '95', reps: 6, rpe: '7', logged_at: new Date(Date.now() - 60_000).toISOString() }]);
  await mount();
  const hold = source === 'hold';
  expect(sheetRows()[0]).toMatchObject({ status: 'complete', weightText: hold ? '95' : '80',
    repsText: hold ? '6' : '5', rpeText: hold ? '7' : '' });
  await act(async () => renderer.root.findByType(DayCompletionBanner).props.onPress());
  const review = renderer.root.findByType(WorkoutCompletionFlowView);
  expect(review.props.presentation.totalVolumeText).toBe(hold ? '570' : '400');
  await act(async () => review.props.onFinish({}));
  await expandFirst();
  await press('Edit set 1');
  await press('rpe');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('9'));
  await press('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ weight_kg: hold ? '95' : '80', reps: hold ? 6 : 5, rpe: '9', completed: true });
});

test('135 R2 #1 a refreshed hold preserves the submitted back-off weight over a stale reps-only edit', async () => {
  const day = plan.days[0];
  const exercise = day.exercises[0];
  const top = exercise.sets[0];
  const drop = { ...top, id: 'drop', set_number: 2, set_type: 'backoff' as const,
    load_mode: 'free_weight' as const, top_set_drop_kg: '10', target_value: null };
  servedPlan = { ...plan, days: [{ ...day, exercises: [{ ...exercise, sets: [top, drop] }] }] };
  serveBenchLogs([{ weight_kg: '120', reps: 5 }, { weight_kg: null, reps: 6, completed: false }]);
  await mount();
  expect(sheetRows()[1].weightText).toBe('110');
  await tapFinish();
  const complete = jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/complete'));
  expect(complete?.[1]?.body).toMatchObject({ fill: [{ set_index: 1, weight_kg: '110', reps: 6 }] });
  servedPlan = { ...plan, days: [{ ...servedPlan.days[0], exercises: [{ ...exercise, sets: [top, { ...drop, filled_by: 'hold' }] }] }] };
  await act(async () => { await client.invalidateQueries(); await new Promise(resolve => setTimeout(resolve, 40)); });
  expect(sheetRows()[1].planSet.filled_by).toBe('hold');
  const reward = renderer.root.findByType(WorkoutCompletionFlowView);
  expect(reward.props.presentation.totalVolumeText).toBe('1,260');
  await act(async () => reward.props.onFinish({}));
  await expandFirst();
  await press('Edit set 2');
  await press('rpe');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('9'));
  await press('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ set_index: 1, weight_kg: '110', reps: 6, rpe: '9', completed: true });
});

test('135 #1 a plan fill beats a stale edit but keeps real successes and failures', async () => {
  serveBench([{ filled_by: 'silent' }, { filled_by: 'silent' }, { filled_by: 'silent' }]);
  const old = pastWorkout('silent');
  serveBenchLogs([{ completed: false, logged_date: '2026-09-07' }, { weight_kg: '97' }, { completed: false, failed: true }]);
  await mount();
  await selectBenchDay(old.id);
  await expandFirst();
  expect(sheetRows().map(row => row.status)).toEqual(['complete', 'complete', 'failed']);
  expect(sheetRows()[1].sourceLog?.weight_kg).toBe('97');
  expect(control('all-day-result-bench-0').props.disabled).toBe(true);
  expect(renderer.root.findAllByProps({ testID: 'week-open-' + old.id })).toHaveLength(0);
});

test('135 R2 #2 switching days during an exercise check stops after the in-flight set without success', async () => {
  const { next } = serveFinishDays();
  serveBench([{}, {}, {}]);
  const old = pastWorkout();
  servedPlan = { ...servedPlan, days: [old, next] };
  serveBenchLogs([{ logged_date: '2026-09-07' }, { completed: false }, { completed: false }]);
  await mount();
  await selectBenchDay(old.id);
  const events = recordHaptics();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const record = jest.spyOn(e1rmLive, 'recordTrainingSetE1RM').mockImplementationOnce(async () => {
    await wait;
    return { refreshed: false, currentKg: null, pr: null };
  });
  try {
    await pressControl('all-day-check-' + old.exercises[0].id);
    expect(record).toHaveBeenCalled();
    expect(logBodies()).toHaveLength(1);
    await selectBenchDay(next.id);
    expect(events).not.toContainEqual([15]);
  } finally {
    await act(async () => { release(); });
  }
  expect(logBodies()).toMatchObject([{ plan_exercise_id: old.exercises[0].id, set_index: 1, completed: true }]);
  expect(openBlocks()).toEqual([next.exercises[0].id]);
  expect(sheetRows()[0].status).toBe('pending');
  expect(events).not.toContainEqual([15]);
  expect(copy()).not.toContain('All sets done');
  await selectBenchDay(old.id);
  expect(sheetRows().map(row => row.status)).toEqual(['complete', 'complete', 'pending']);
  expect(openBlocks()).toEqual([old.exercises[0].id]);
});

test('135 R2 #2 switching days preserves separately tapped catch-ups already queued for the old day', async () => {
  const { next } = serveFinishDays();
  serveBench([{}, {}]);
  const old = pastWorkout();
  servedPlan = { ...servedPlan, days: [old, next] };
  serveBenchLogs([{ completed: false }, { completed: false, weight_kg: '97' }]);
  await mount();
  await selectBenchDay(old.id);
  const release = blockNextSetSave();
  try {
    await pressControl('all-day-result-bench-0');
    await pressControl('all-day-result-bench-1');
    await selectBenchDay(next.id);
  } finally {
    await act(async () => { release(); });
  }
  expect(logBodies()).toMatchObject([
    { plan_exercise_id: old.exercises[0].id, set_index: 0, completed: true },
    { plan_exercise_id: old.exercises[0].id, set_index: 1, completed: true, weight_kg: '97' },
  ]);
  expect(sheetRows()[0].status).toBe('pending');
  expect(copy()).not.toContain('All sets done');
});

test.each([true, false])('135 #7 an edited set uses the catch-up date only on a finished day (finished=%s)', async finished => {
  serveBench([{}, {}, {}]);
  const day = servedPlan.days[0];
  if (finished) servedPlan = { ...servedPlan, days: [{ ...day, completed_at: new Date().toISOString(), completion_source: 'manual' }] };
  const yesterday = offsetDate(gymDayToday(), -1);
  serveBenchLogs([{ logged_date: yesterday }, { logged_date: yesterday, completed: false, weight_kg: '97' }]);
  await mount();
  await expandFirst();
  await pressControl('all-day-result-bench-1');
  expect(logBodies()).toMatchObject([{ weight_kg: '97', completed: true, logged_date: finished ? gymDayToday() : yesterday }]);
});

test.each(['set sync', 'gate write'])('135 R2 #4A clearing the only result during Retry (%s) stops reward and submission', async stage => {
  const { first } = serveTwoExercises();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') await wait;
    return request(path, options);
  });
  await mount();
  jest.useFakeTimers();
  const result = 'all-day-result-' + first.sets[0].id;
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  try {
    await pressControl(result);
    await pressControl('finish-workout');
    await press('Do later');
    await elapse(20_001);
    if (stage === 'gate write') storage.mockClear().mockImplementation(async (key, value) => {
      if (key.startsWith('training.completion-gate.')) await wait;
      return write(key, value);
    });
    await press(t('student.setSync.retry'));
    if (stage === 'gate write') expect(storage).toHaveBeenCalledWith('training.completion-gate.v1.' + studentId, expect.any(String));
    else expect(control('finish-workout').props.accessibilityRole).toBe('progressbar');
    await expandFirst();
    await pressControl(result);
    expect(sheetRows()[0].status).toBe('failed');
    expect(accountSetSync(studentId).gate.retryMode(plan.days[0].id)).toBe('later');
    await pressControl(result);
  } finally {
    storage.mockImplementation(write);
    await act(async () => { release(); });
  }
  await elapse(50);
  expect(sheetRows()[0].status).toBe('pending');
  expect(logBodies()).toMatchObject([{ completed: true }, { failed: true }, { completed: false, failed: false }]);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(accountSetSync(studentId).gate.retryMode(plan.days[0].id)).toBeUndefined();
  expect(control('finish-workout').props.accessibilityState.disabled).toBe(false);
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 2 sets done');
  await pressControl('finish-workout');
  expect(copy()).toContain('Mark all 2 sets as done?');
  expect(copy()).not.toContain('Do later');
});

test.each(['network', 'video'])('135 R2 #4B clearing the last result while waiting for %s cancels Do later across restart', async waiting => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  const { first } = serveTwoExercises();
  const dayId = plan.days[0].id;
  const id = first.sets[0].id;
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let offline = false;
  let completes = 0;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete')) {
      if (offline) throw new ApiError('network', 'Offline');
      completes++;
    }
    return request(path, options);
  });
  await mount();
  await pressControl('all-day-result-' + id);
  const { gate, queue } = accountSetSync(studentId);
  expect(queue.pending(dayId)).toHaveLength(0);
  await act(async () => {
    if (waiting === 'network') {
      offline = true;
      network.mock.calls.forEach(([listener]) => listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]));
    } else {
      useVideoUploadStore.setState({ hydrated: true, records: { [studentId + ':' + id]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploading' } } });
    }
  });
  await pressControl('finish-workout');
  await press('Do later');
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  expect(gate.intent(dayId)).toMatchObject({ mode: 'later', released: true });
  expect(renderer.root.findAllByProps({ testID: 'video-completion-progress' }).length).toBeGreaterThan(0);
  await expandFirst();
  await pressControl('all-day-result-' + id);
  expect(gate.retryMode(dayId)).toBe('later');
  await pressControl('all-day-result-' + id);
  expect(sheetRows()[0].status).toBe('pending');
  expect(gate.retryMode(dayId)).toBeUndefined();
  expect(control('finish-workout').props.accessibilityState.disabled).toBe(false);
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 2 sets done');
  offline = false;
  if (waiting === 'video') await act(async () => useVideoUploadStore.setState({ records: {
    [studentId + ':' + id]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded' },
  } }));
  await restartApp();
  expect(accountSetSync(studentId).queue.pending(dayId)).toHaveLength(0);
  expect(completes).toBe(0);
  expect(accountSetSync(studentId).gate.retryMode(dayId)).toBeUndefined();
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 2 sets done');
});

test('135 R2 #4 clearing during video storage loading prevents a new Do later hold', async () => {
  const { first } = serveTwoExercises();
  const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const delayed = jest.mocked(AsyncStorage.getItem).mockClear().mockImplementation(async key => {
    if (key === 'training.videoUploads.v1') await wait;
    return read(key);
  });
  try {
    await mount();
    const result = 'all-day-result-' + first.sets[0].id;
    await pressControl(result);
    await pressControl('finish-workout');
    await press('Do later');
    expect(delayed).toHaveBeenCalledWith('training.videoUploads.v1');
    expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
    await expandFirst();
    await pressControl(result);
    await pressControl(result);
    expect(sheetRows()[0].status).toBe('pending');
  } finally {
    delayed.mockImplementation(read);
    await act(async () => { release(); });
  }
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(control('finish-workout').props.accessibilityState.disabled).toBe(false);
});

test('135 R2 #4 queued clears on a day left before video delivery cancel only when both results are gone', async () => {
  const { next } = serveFinishDays();
  serveBench([{}, {}, {}]);
  const day = servedPlan.days[0];
  servedPlan = { ...servedPlan, days: [day, next] };
  serveBenchLogs([{ completed: false, failed: true }, { completed: false, failed: true }]);
  await mount();
  const key = studentId + ':bench-0';
  await act(async () => useVideoUploadStore.setState({ hydrated: true, records: {
    [key]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploading' },
  } }));
  await pressControl('finish-workout');
  await press('Do later');
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  await expandFirst();
  const release = blockNextSetSave();
  try {
    await pressControl('all-day-result-bench-0');
    expect(accountSetSync(studentId).gate.retryMode(day.id)).toBe('later');
    await pressControl('all-day-result-bench-1');
    await selectBenchDay(next.id);
    expect(sheetRows()[0].exercise.plan_day_id).toBe(next.id);
  } finally {
    await act(async () => { release(); });
  }
  expect(logBodies()).toMatchObject([0, 1].map(set_index => ({ set_index, completed: false, failed: false })));
  await act(async () => useVideoUploadStore.setState({ records: { [key]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded' } } }));
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
  await selectBenchDay(day.id);
  expect(control('finish-workout').props.accessibilityLabel).toContain('0 of 3 sets done');
});

test('135 #12 retrying Do later after clearing the only result discards the hold and asks again', async () => {
  const { first } = serveTwoExercises();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') await wait;
    return request(path, options);
  });
  await mount();
  jest.useFakeTimers();
  const result = 'all-day-result-' + first.sets[0].id;
  try {
    await pressControl(result);
    await pressControl('finish-workout');
    await press('Do later');
    await elapse(20_001);
    expect(copy()).toContain(t('student.setSync.retry'));
    await expandFirst();
    await pressControl(result);
    await pressControl(result);
    expect(sheetRows()[0].status).toBe('pending');
  } finally {
    await act(async () => { release(); });
  }
  await press(t('student.setSync.retry'));
  await elapse(50);
  const completes = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));
  expect(completes()).toHaveLength(0);
  expect(accountSetSync(studentId).gate.retryMode(plan.days[0].id)).toBeUndefined();
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(copy()).toContain('Mark all 2 sets as done?');
  expect(copy()).not.toContain('Do later');
  await press('Mark all done');
  expect(completes()).toHaveLength(1);
  expect(completes()[0][1]?.body).toMatchObject({ fill_remaining: true });
});

test.each(['adds a prescription', 'returns the other result'])('135 #6 catch-up and rest follow a refresh that %s during a save', async change => {
  AppState.currentState = 'active';
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, JSON.stringify({ settingsSeen: true }));
  const adding = change === 'adds a prescription';
  const target = { rest_seconds: 90 };
  serveBench(adding ? [target] : [target, {}]);
  const old = pastWorkout();
  await mount();
  await selectBenchDay(old.id);
  const release = blockNextSetSave();
  try {
    await pressControl('all-day-result-bench-0');
    if (adding) {
      const first = old.exercises[0];
      servedPlan = { ...servedPlan, days: [{ ...old, exercises: [{ ...first, sets: [
        ...first.sets, { ...first.sets[0], id: 'bench-1', set_number: 2 },
      ] }] }, servedPlan.days[1]] };
    } else {
      serveBenchLogs([{ set_index: 1 }]);
    }
    await act(async () => { await client.invalidateQueries(); await new Promise(resolve => setTimeout(resolve, 40)); });
    expect(sheetRows()[1].status).toBe(adding ? 'pending' : 'complete');
  } finally {
    await act(async () => { release(); });
  }
  if (adding) {
    expect(copy()).not.toContain('All sets done');
    expectRest('1:30');
  } else {
    expect(copy()).toContain('All sets done');
    expect(ring()).toBeUndefined();
  }
});

test.each([false, true])('135 #4 a rejected last catch-up offers Retry and only confirms after success (restart=%s)', async restart => {
  const old = pastWorkout();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let attempts = 0;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') {
      if (++attempts === 1) throw new ApiError('backend', 'Rejected', { status: 422 });
      await wait;
    }
    return request(path, options);
  });
  await mount();
  await selectBenchDay(old.id);
  await pressControl('all-day-result-' + old.exercises[0].sets[0].id);
  try {
    expect(copy()).not.toContain('All sets done');
    if (restart) {
      await act(async () => renderer.unmount());
      client.clear();
      const user = useSessionStore.getState().user;
      useSessionStore.setState({ user: null });
      useSessionStore.setState({ user });
      await mount();
      await selectBenchDay(old.id);
    }
    expect(copy()).toContain(t('student.setSync.retry'));
    await press(t('student.setSync.retry'));
    expect(attempts).toBe(2);
    expect(copy()).not.toContain('All sets done');
  } finally {
    await act(async () => { release(); });
  }
  expect(copy()).toContain('All sets done');
  expect(copy()).not.toContain(t('student.setSync.retry'));
  expect(logBodies()[1]).toEqual(logBodies()[0]);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
});

async function revisitWithEmptyExercise() {
  const { first, second } = serveTwoExercises();
  await mount();
  await act(async () => renderer.root.findByType(AllDayBody).props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onConfirm(['60000000-0000-4000-8000-000000000009']));
  const added = renderer.root.findByType(AllDayBody).props.sheet.exercises.at(-1).exercise.id;
  const old = pastWorkout();
  await act(async () => { await client.invalidateQueries(); await new Promise(resolve => setTimeout(resolve, 40)); });
  await selectBenchDay(old.id);
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(false);
  return { first, second, added };
}

test('135 #8 an empty read-only added exercise has no check and finishing hides the remaining checks', async () => {
  const { first, second, added } = await revisitWithEmptyExercise();
  expect(control('all-day-exercise-' + added)).toBeDefined();
  expect(renderer.root.findAllByProps({ testID: 'all-day-check-' + added }).length).toBe(0);
  await pressControl('all-day-check-' + first.id);
  expect(control('all-day-check-' + first.id).props.accessibilityState.checked).toBe(true);
  await pressControl('all-day-check-' + second.id);
  for (const id of [first.id, second.id, added]) {
    expect(renderer.root.findAllByProps({ testID: 'all-day-check-' + id }).length).toBe(0);
  }
  expect(logBodies()).toHaveLength(2);
});

test('135 #9 catch-up wraps past a blank added exercise and collapses after the last prescription', async () => {
  const { first, second } = await revisitWithEmptyExercise();
  await expandExercise(second.id);
  await pressControl('all-day-check-' + second.id);
  expect(openBlocks()).toEqual([first.id]);
  jest.useFakeTimers();
  await pressControl('all-day-result-' + first.sets[0].id);
  await elapse(800);
  expect(openBlocks()).toEqual([]);
});

test.each([true, false])('135 #10 only an editable unrecorded extra keeps the exercise open (past=%s)', async past => {
  const { first, second } = serveTwoExercises();
  const day = servedPlan.days[0];
  if (past) pastWorkout();
  else servedPlan = { ...servedPlan, days: [{ ...day, completed_at: new Date().toISOString() }] };
  serveBenchLogs([{ set_index: 1, completed: false, weight_kg: '80', reps: 5 }]);
  await mount();
  await selectBenchDay(day.id);
  await expandFirst();
  expect(sheetRows()[1]).toMatchObject({ kind: 'extra', status: 'pending', weightText: '80' });
  jest.useFakeTimers();
  await pressControl('all-day-result-' + first.sets[0].id);
  await elapse(800);
  expect(openBlocks()).toEqual([past ? second.id : first.id]);
  expect(logBodies()).toMatchObject([{ plan_exercise_id: first.id, set_index: 0 }]);
});

test('135 #11 after Do later, only a new nonfinal check starts rest, not edits or failure', async () => {
  const [first, second, third] = await mountRestSets('main_lift', [45, 90, 120]);
  await first();
  await pressControl('finish-workout');
  await press('Do later');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  await expandFirst();
  expectIdle();
  await second();
  expectRest('1:30');
  await pressControl('rest-ring');
  await press(t('training.restRing.end'));
  await press('Edit set 2');
  await press('9'); await press('0'); await press('Hide keyboard');
  expect(sheetRows()[1].weightText).toBe('90');
  expectIdle();
  await second();
  expect(sheetRows()[1].status).toBe('failed');
  expectIdle();
  await third();
  expectIdle();
});

test.each(['edit', 'fill'])('135 #3 a pending exercise check respects a newer %s after switching days', async change => {
  const { next } = serveFinishDays();
  serveBench([{}, {}]);
  const old = pastWorkout();
  servedPlan = { ...servedPlan, days: [old, next] };
  serveBenchLogs([{ completed: false }, { completed: false }]);
  await mount();
  await selectBenchDay(old.id);
  const events = recordHaptics();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const record = e1rmLive.recordTrainingSetE1RM;
  jest.spyOn(e1rmLive, 'recordTrainingSetE1RM').mockImplementationOnce(async input => { await wait; return record(input); });
  try {
    await pressControl('all-day-check-' + old.exercises[0].id);
    expect(logBodies()).toHaveLength(1);
    await selectBenchDay(next.id);
    if (change === 'edit') {
      await selectBenchDay(old.id);
      await act(async () => renderer.root.findByType(AllDayBody).props.onSave({ ...sheetRows()[1], weightText: '87', weightEdited: true }));
    } else {
      const exercise = old.exercises[0];
      const sets = [exercise.sets[0], { ...exercise.sets[1], filled_by: 'silent' as const }];
      servedPlan = { ...servedPlan, days: [{ ...old, exercises: [{ ...exercise, sets }] }, next] };
      await act(async () => { await client.invalidateQueries(); });
    }
  } finally {
    await act(async () => { release(); });
  }
  if (change === 'edit') {
    expect(logBodies().slice(1)).toMatchObject([
      { set_index: 1, weight_kg: '87', completed: false },
      { set_index: 1, weight_kg: '87', completed: true },
    ]);
  } else {
    expect(logBodies()).toHaveLength(1);
    expect(events).not.toContainEqual([15]);
  }
});

test('135 R2 #3 a rejected same-day edit after Do later and a confirmed catch-up retries only that edit', async () => {
  const [first, second] = await mountRestSets('main_lift', [45, 90]);
  await first();
  await pressControl('finish-workout');
  await press('Do later');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  expect(accountSetSync(studentId).gate.intent(plan.days[0].id)).toBeUndefined();
  jest.useFakeTimers();
  await expandFirst();
  await second();
  expect(copy()).toContain('All sets done');
  await elapse(2100);
  await expandFirst();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let reject = true;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log' && reject) throw new ApiError('backend', 'Rejected', { status: 422 });
    return request(path, options);
  });
  await second();
  expect(logBodies()[2]).toMatchObject({ set_index: 1, failed: true });
  expect(copy()).toContain(t('student.setSync.retry'));
  reject = false;
  await press(t('student.setSync.retry'));
  expect(logBodies()).toHaveLength(4);
  expect(logBodies()[3]).toEqual(logBodies()[2]);
  expect(copy()).not.toContain(t('student.setSync.retry'));
  expect(copy()).not.toContain('All sets done');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(1);
});

test('135 #4 retrying the original automatic completion does not announce a catch-up', async () => {
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let reject = true;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log' && reject) throw new ApiError('backend', 'Rejected', { status: 422 });
    return request(path, options);
  });
  await mount();
  await pressControl('all-day-result-' + plan.days[0].exercises[0].sets[0].id);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  reject = false;
  await press(t('student.setSync.retry'));
  expect(logBodies()).toHaveLength(2);
  expect(copy()).not.toContain('All sets done');
});

test('135 #1 clearing a fill offline on the completion day keeps the new edit visible', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  serveBench([{ filled_by: 'hold' }]);
  const day = servedPlan.days[0];
  servedPlan = { ...servedPlan, days: [{ ...day, completed_at: new Date().toISOString(), completion_source: 'manual' }] };
  serveBenchLogs([{ filled_by: 'hold', assumed: true }]);
  await mount();
  await expandFirst();
  await act(async () => {
    network.mock.calls.forEach(([listener]) => listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]));
  });
  await pressControl('all-day-result-bench-0');
  expect(sheetRows()[0].status).toBe('failed');
  await pressControl('all-day-result-bench-0');
  expect(sheetRows()[0].status).toBe('pending');
  expect(copy()).toContain('0/1 set done');
  expect(logBodies()).toHaveLength(0);
});

test.each(['after delivery', 'while sending'])('135 #4 a rejected follow-up edit %s still offers Retry without a second receipt', async timing => {
  const old = pastWorkout();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let attempts = 0;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') {
      attempts++;
      if (attempts === 1 && timing === 'while sending') await wait;
      else if (attempts === 2) throw new ApiError('backend', 'Rejected', { status: 422 });
    }
    return request(path, options);
  });
  await mount();
  await selectBenchDay(old.id);
  jest.useFakeTimers();
  const result = 'all-day-result-' + old.exercises[0].sets[0].id;
  try {
    await pressControl(result);
    if (timing === 'after delivery') {
      expect(copy()).toContain('All sets done');
      await elapse(2100);
      await expandFirst();
    }
    await pressControl(result);
  } finally {
    await act(async () => { release(); });
  }
  expect(logBodies()).toMatchObject([{ completed: true }, { failed: true }]);
  expect(copy()).not.toContain('All sets done');
  expect(copy()).toContain(t('student.setSync.retry'));
  await press(t('student.setSync.retry'));
  expect(logBodies()[2]).toEqual(logBodies()[1]);
  expect(copy()).not.toContain(t('student.setSync.retry'));
  expect(copy().includes('All sets done')).toBe(timing === 'while sending');
});

test('135 a silent workout shows just its missing prescriptions before and after selection', async () => {
  serveBench([{}, {}, { filled_by: 'silent' }, {}]);
  const old = pastWorkout('silent');
  serveBenchLogs([{ logged_date: '2026-09-07' }, { completed: false, failed: true }, { set_index: 4, completed: false }]);
  await mount();
  const remaining = () => renderer.root.findByProps({ testID: 'week-open-' + old.id }).findByType(Text).props.children;
  expect(remaining()).toBe(1);
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  expect(remaining()).toBe(1);
  expect(copy()).toContain('3/4 sets done');
  expect(copy()).toContain('View review');
  expect(copy()).not.toContain('Undo');
  expect(control('all-day-exercise-' + old.exercises[0].id).props.accessibilityState.expanded).toBe(true);
  expect(control('all-day-check-' + old.exercises[0].id).props.accessibilityState.checked).toBe(false);
});

test('135 mixed old rows limit edits, pad fill and video, redate the last result and never finish twice', async () => {
  AppState.currentState = 'active';
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, JSON.stringify({ settingsSeen: true }));
  serveBench([{}, { rest_seconds: 90 }, {}]);
  const old = pastWorkout();
  const logged_date = '2026-09-07';
  serveBenchLogs([{ logged_date }, { logged_date, completed: false, weight_kg: '99' }, { logged_date, completed: false, weight_kg: '90' }]);
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  const result = (i: number) => 'all-day-result-bench-' + i;
  expect(control(result(0)).props.disabled).toBe(true);
  expect(control(result(1)).props.disabled).toBe(false);
  expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(2);
  expect(copy()).not.toContain('Add exercise');
  expect(renderer.root.findAllByProps({ testID: 'training-add-set' })).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'training-add-warmup' })).toHaveLength(0);
  await benchInput(1, 'weight');
  const pad = renderer.root.findByType(NumberPad);
  expect(pad.props.addSetDisabled).toBe(true);
  await act(async () => pad.props.onFill('up'));
  await press('Hide keyboard');
  expect(logBodies()).toEqual([]);
  await pressControl(result(1));
  expect(logBodies()).toEqual([expect.objectContaining({ set_index: 1, weight_kg: '99', logged_date: gymDayToday() })]);
  expect(copy()).toContain('2/3 sets done');
  expectRest('1:30');
  await pressControl('all-day-check-' + old.exercises[0].id);
  expect(logBodies()).toHaveLength(2);
  expect(logBodies()[1]).toMatchObject({ set_index: 2, weight_kg: '90', logged_date: gymDayToday() });
  expect(copy()).toContain('Workout completed · 3 sets');
  expect(copy()).toContain('All sets done');
  expect(renderer.root.findAllByProps({ testID: 'week-open-' + old.id })).toHaveLength(0);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toEqual([]);
  await expandFirst();
  await pressControl(result(1));
  await pressControl(result(1));
  expect(logBodies().slice(-2)).toMatchObject([{ failed: true, logged_date: gymDayToday() }, { completed: false, failed: false, logged_date: gymDayToday() }]);
  expect(copy()).toContain('2/3 sets done');
});

test('135 Do later keeps 1/2 while a set is still syncing', async () => {
  const { first } = serveTwoExercises();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') await wait;
    return request(path, options);
  });
  await mount();
  await pressControl('all-day-result-' + first.sets[0].id);
  await pressControl('finish-workout');
  await press('Do later');
  try {
    expect(control('finish-workout').props.accessibilityRole).toBe('progressbar');
    expect(control('finish-workout').props.accessibilityLabel).toContain('1 of 2 sets done');
  } finally {
    await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 40)); });
  }
  expect(renderer.root.findByType(WorkoutCompletionFlowView).props.presentation.setCompletionLabel).toBe('1 set to do later');
});

test('135 backfill and already filled history stay read-only even beside a newly open day', async () => {
  const old = pastWorkout('backfill');
  const filled = { ...old, id: 'filled', day_of_week: 2, completion_source: 'silent' as const,
    exercises: old.exercises.map(ex => ({ ...ex, id: 'filled-ex', plan_day_id: 'filled',
      sets: ex.sets.map(set => ({ ...set, id: 'filled-set', plan_exercise_id: 'filled-ex', filled_by: 'silent' as const })) })) };
  servedPlan = { ...plan, days: [old, filled, servedPlan.days[1]] };
  await mount();
  for (const day of [old, filled]) {
    expect(renderer.root.findAllByProps({ testID: 'week-open-' + day.id })).toHaveLength(0);
    await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(day.id));
    expect(control('all-day-exercise-' + day.exercises[0].id).props.accessibilityState.expanded).toBe(false);
    await expandExercise(day.exercises[0].id);
    expect(control('all-day-result-' + day.exercises[0].sets[0].id).props.disabled).toBe(true);
    expect(renderer.root.findAllByType(VideoAttachmentControls)).toHaveLength(0);
  }
});

test('135 an old open set is reachable from the completed plan, including offline edits after remount', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  const old = pastWorkout();
  servedPlan = { ...plan, days: [old] };
  await mount();
  const select = () => act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  await select();
  await act(async () => {
    network.mock.calls.forEach(([listener]) => listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]));
  });
  const result = 'all-day-result-' + old.exercises[0].sets[0].id;
  await pressControl(result);
  expect(copy()).toContain('Workout completed · 1 set');
  expect(logBodies()).toEqual([]);
  await act(async () => renderer.unmount());
  client.clear();
  await mount();
  expect(renderer.root.findAllByProps({ testID: 'week-open-' + old.id })).toHaveLength(0);
  await select();
  await expandFirst();
  expect(control(result).props.disabled).toBe(false);
  expect(sheetRows()[0].sourceLog?.logged_date).toBe(gymDayToday());
});

test('135 a manual partial finish can be undone without discarding the recorded set', async () => {
  const { first } = serveTwoExercises();
  const initial = servedPlan;
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete') && options?.method === 'DELETE') {
      servedPlan = initial;
      return undefined as never;
    }
    return request(path, options);
  });
  await mount();
  await pressControl('all-day-result-' + first.sets[0].id);
  await pressControl('finish-workout'); await press('Do later');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  expect(copy()).toContain('1/2 sets done');
  await press(t('student.todayWorkoutScreen.copy023'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  expect(control('finish-workout').props.accessibilityLabel).toContain('1 of 2 sets done');
  expect(sheetRows()[0].status).toBe('complete');
  expect(logBodies()).toHaveLength(1);
});

test('135 a completed day’s exercise check leaves an optional draft alone and stops when all prescriptions have results', async () => {
  serveBench([{}, {}]);
  const day = servedPlan.days[0];
  servedPlan = { ...servedPlan, days: [{ ...day, completed_at: new Date().toISOString() }] };
  serveBenchLogs([{}]);
  await mount(); await expandFirst();
  await press('＋ Add set'); await press('Hide keyboard');
  const check = 'all-day-check-' + day.exercises[0].id;
  await pressControl(check);
  expect(logBodies()).toEqual([expect.objectContaining({ set_index: 1 })]);
  await pressControl(check);
  expect(logBodies()).toHaveLength(1);
  expect(sheetRows().at(-1)?.status).toBe('pending');
});

test.each(['sets', 'check'])('135 catching up by %s closes a finished exercise and opens the next one with open sets, wrapping around', async by => {
  const { first, second } = serveTwoExercises();
  const old = pastWorkout();
  const third = { ...first, id: '50000000-0000-4000-8000-000000000003', sort_order: 9, sets: first.sets.map(set => ({ ...set, id: 'third-set', plan_exercise_id: '50000000-0000-4000-8000-000000000003' })) };
  servedPlan = { ...servedPlan, days: [{ ...old, exercises: [first, second, third] }, servedPlan.days[1]] };
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  expect(openBlocks()).toEqual([first.id]);
  await pressControl('all-day-exercise-' + third.id);
  jest.useFakeTimers();
  await pressControl(by === 'sets' ? 'all-day-result-third-set' : 'all-day-check-' + third.id);
  await elapse(800);
  expect(openBlocks()).toEqual([first.id]);
});

test('135 the last open set shows its check for a moment before the exercise closes', async () => {
  const old = pastWorkout();
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  expect(openBlocks()).toEqual([old.exercises[0].id]);
  jest.useFakeTimers();
  await pressControl('all-day-result-' + old.exercises[0].sets[0].id);
  expect(copy()).toContain('All sets done');
  expect(openBlocks()).toEqual([old.exercises[0].id]);
  await elapse(800);
  expect(openBlocks()).toEqual([]);
});

test('135 a new prescription after Mark all done is never inferred as a local fill', async () => {
  await mount();
  await tapFinish();
  await act(async () => renderer.root.findByType(WorkoutCompletionFlowView).props.onFinish({}));
  const day = servedPlan.days[0];
  const exercise = day.exercises[0];
  servedPlan = { ...servedPlan, days: [{ ...day, exercises: [{ ...exercise, sets: [
    { ...exercise.sets[0], filled_by: 'hold' }, { ...exercise.sets[0], set_number: 2, id: 'new-set' },
  ] }] }] };
  await act(async () => { await client.invalidateQueries(); await new Promise(resolve => setTimeout(resolve, 40)); });
  expect(copy()).toContain('1/2 sets done');
  expect(sheetRows()[1].status).toBe('pending');
});

test('135 checking an old exercise immediately after a number edit keeps the new weight', async () => {
  serveBench([{}, {}]);
  const old = pastWorkout();
  serveBenchLogs([{ logged_date: '2026-09-07', completed: false, weight_kg: '80' }]);
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  await act(async () => {
    const body = renderer.root.findByType(AllDayBody);
    body.props.onSave({ ...sheetRows()[0], weightText: '87', weightEdited: true });
    body.props.onToggle(old.exercises[0].id);
  });
  expect(sheetRows()[0].sourceLog).toMatchObject({ weight_kg: '87', completed: true, logged_date: gymDayToday() });
});

test.each([true, false])('135 silent completion waits for server confirmation and follows fill=%s', async fill => {
  const { day, next } = serveFinishDays();
  const first = day.exercises[0];
  const second = next.exercises[0];
  const addSlot = (ex: typeof first) => ({ ...ex, sets: [ex.sets[0], { ...ex.sets[0], id: ex.id + '-2', set_number: 2 }] });
  const prior = { ...day, exercises: [addSlot(first)] };
  const current = { ...next, exercises: [addSlot(second)] };
  servedPlan = { ...plan, days: [prior, current] };
  const yesterday = '2026-09-07';
  serveBenchLogs([{ logged_date: yesterday, logged_at: yesterday + 'T12:00:00Z' }]);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') {
      await wait;
      const ex = prior.exercises[0];
      const sets = ex.sets.map((set, i) => fill && i === 1 ? { ...set, filled_by: 'silent' as const } : set);
      servedPlan = { ...plan, days: [{ ...prior, completed_at: yesterday + 'T12:00:00Z', completion_source: 'silent', exercises: [{ ...ex, sets }] }, current] };
    }
    return request(path, options);
  });
  await mount();
  const strip = () => renderer.root.findByType(TrainingWeekStrip).props;
  const badge = () => renderer.root.findAllByProps({ testID: 'week-open-' + prior.id });
  try {
    expect(strip().strip.selectedDay.id).toBe(current.id);
    await pressControl('all-day-result-' + second.sets[0].id);
    expect(strip().plan.days[0].completed_at).toBeFalsy();
    expect(badge()).toHaveLength(0);
  } finally {
    await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 60)); });
  }
  expect(strip().plan.days[0].completion_source).toBe('silent');
  expect(strip().strip.selectedDay.id).toBe(current.id);
  if (fill) expect(badge()).toHaveLength(0);
  else expect(badge()[0].findByType(Text).props.children).toBe(1);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/complete'))).toBe(false);
});

const bodyweightSet = { load_mode: 'bodyweight', target_reps: 10, target_rpe: null, rir_target: 2 } as const;

test('137 backspacing both digits and hiding the pad saves an empty bodyweight load', async () => {
  serveBench([bodyweightSet]);
  await mount();
  await expandFirst();
  await press('Bodyweight, add weight');
  await pressPad('1');
  await pressPad('0');
  expect(logBodies().at(-1)).toMatchObject({ weight_kg: '10' });
  await pressPad('Backspace');
  await pressPad('Backspace');
  await pressPad('Hide keyboard');
  const saved = logBodies().at(-1);
  expect(saved).toMatchObject({ weight_kg: null, completed: false });
  expect(sheetRows()[0].weightText).toBe('');
  expect(copy()).toContain('＋ kg');
  await act(async () => renderer.unmount());
  client.clear();
  serveBenchLogs([saved as object]);
  await mount();
  await expandFirst();
  expect(copy()).toEqual(expect.arrayContaining(['BW', '＋ kg']));
  expect(sheetRows()[0].weightText).toBe('');
});

test('137 three pending sets show bodyweight and RIR targets, checking the exercise records neither', async () => {
  setLocaleOverride('zh');
  const { second } = serveTwoExercises();
  serveBench([bodyweightSet, bodyweightSet, bodyweightSet]);
  servedPlan.days[0].exercises.push(second);
  await mount();
  await expandFirst();
  expect(copy().filter(text => text === '自重')).toHaveLength(3);
  expect(copy().filter(text => text === '＋ kg')).toHaveLength(3);
  expect(copy().filter(text => text === 'RIR 2')).toHaveLength(3);
  expect(copy().join(' ')).not.toContain('目标 自重');
  const cells = renderer.root.findAllByType(FeedbackPressable).filter(node => node.props.accessibilityLabel === '自重，加负重');
  expect(cells).toHaveLength(3);
  expect(cells[0].props.style.height).toBe(48);
  await pressControl(`all-day-check-${plan.days[0].exercises[0].id}`);
  expect(logBodies()).toHaveLength(3);
  for (const body of logBodies()) expect(body).toMatchObject({ weight_kg: null, reps: 10, rpe: null, actual_rir: null, completed: true });
  expect(copy()).toContain('自重');
  await expandFirst();
  expect(copy().filter(text => text === '自重')).toHaveLength(3);
  expect(copy()).not.toContain('＋ kg');
  expect(copy()).toEqual(expect.arrayContaining(['RIR —', '原 RIR 2']));
});

test('137 after checking a set the weight cell still opens for added load', async () => {
  serveBench([bodyweightSet, bodyweightSet]);
  await mount();
  await expandFirst();
  await benchResult(0);
  await benchInput(0, 'Bodyweight, add weight');
  await pressPad('1');
  await pressPad('0');
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ weight_kg: '10', completed: true, actual_rir: null });
  const cell = renderer.root.findAllByType(FeedbackPressable).find(button => button.props.accessibilityLabel === 'Bodyweight plus 10 kilograms')!;
  const texts = cell.findAllByType(Text);
  expect(texts.map(node => [node.props.children].flat()[0])).toEqual(['BW', '+10', ' kg']);
  expect(texts.map(node => StyleSheet.flatten(node.props.style).color)).toEqual([
    resolveColors('light').textPrimary, resolveColors('light').textPrimary, resolveColors('light').textMuted,
  ]);
  expect(copy()).not.toContain('was —');
});

test('137 legacy null, failed zero and read-only bodyweight sets retain actual reps and effort', async () => {
  serveBench([{ ...bodyweightSet, load_mode: null, target_value: '10', coach_note: '自重 Slow down' }, bodyweightSet, bodyweightSet]);
  const settled = servedPlan.days[0];
  settled.completed_at = new Date(Date.now() - 86_400_000).toISOString();
  // The third set has no result. Only backfilled history keeps such a set read-only (spec 135).
  settled.completion_source = 'backfill';
  servedPlan.days.push({ ...plan.days[0], id: 'open', week_number: 2, exercises: [] });
  serveBenchLogs([{ weight_kg: null, reps: 10 }, { weight_kg: '0', reps: 11, completed: false, failed: true }]);
  await mount();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(settled.id));
  await expandFirst();
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(false);
  expect(copy().filter(text => text === 'BW')).toHaveLength(3);
  expect(copy()).not.toContain('＋ kg');
  expect(copy()).toEqual(expect.arrayContaining(['× 10', '× 11', 'RPE 8']));
  expect(copy().join(' ')).toContain('Slow down');
  expect(copy().join(' ')).not.toContain('自重');
});

test('137 bodyweight targets are secondary text only, including legacy projections', async () => {
  const base = { ...bodyweightSet, rir_target: null };
  serveBench([{ ...base, target_rpe: '9' }, { ...base, rpe_low: '7', rpe_high: '8' },
    { ...base, target_pct: '75' }, base,
    { ...base, load_mode: null, target_value: '10', coach_note: 'bodyweight', target_rpe: '7' },
    { ...bodyweightSet, load_mode: null, target_value: '10', coach_note: '自重' }]);
  await mount();
  await expandFirst();
  const efforts = sheetRows().map(row => control(`all-day-edit-effort-${row.stableSetId}`).findByType(Text));
  expect(efforts.map(node => node.props.children)).toEqual(['RPE 9', 'RPE 7–8', '75% · 1RM', 'RPE —', 'RPE 7', 'RIR 2']);
  expect(efforts.every(node => StyleSheet.flatten(node.props.style).color === resolveColors('light').textSecondary)).toBe(true);
  for (const video of renderer.root.findAllByType(VideoAttachmentControls)) {
    expect(video.props.buildLogRequest()).toMatchObject({ weight_kg: null, rpe: null, actual_rir: null });
  }
});

// Spec 112 (Dec 26): the unit stays on the field, only the name and set follow RPE/RIR.
const expectBenchWeightEditor = (ordinal: string, title: string) => {
  const padText = renderer.root.findByType(NumberPad).findAllByType(Text).map(node => node.props.children);
  expect(padText).toEqual(expect.arrayContaining(['Bench', ` · ${ordinal}`]));
  expect(padText).not.toContain(title);
  expect(copy()).toContain(title);
};

test.each<[Locale, string, string, string, string, string]>([
  ['zh', 'kg', '自重', '自重，加负重', '额外负重 kg', '第 1 组'],
  ['zh-Hant', 'lb', '自重', '自重，加負重', '額外負重 lb', '第 1 組'],
  ['en', 'lb', 'BW', 'Bodyweight, add weight', 'Extra weight lb', 'Set 1'],
])('137 %s zero load opens with a muted placeholder and the unit on the weight field', async (locale, unit, placeholder, label, title, ordinal) => {
  setLocaleOverride(locale);
  serveBench([bodyweightSet], { unit_preference: unit });
  serveBenchLogs([{ completed: false, weight_kg: '0', reps: 10, rpe: null }]);
  await mount();
  await expandFirst();
  expect(copy()).toContain(`＋ ${unit}`);
  await press(label);
  expectBenchWeightEditor(ordinal, title);
  const field = renderer.root.findAllByType(FeedbackPressable).find(button => button.props.accessibilityLabel === 'weight')!;
  expect(field.findByType(Text).props.children).toBe(placeholder);
  expect(StyleSheet.flatten(field.findByType(Text).props.style).color).toBe(resolveColors('light').textMuted);
  await pressPad('1');
  await pressPad('0');
  await pressPad(t('training.pad.hide'));
  expect(logBodies().at(-1)).toMatchObject({ weight_kg: unit === 'kg' ? '10' : '4.5' });
  const spoken = locale === 'zh' ? '自重加 10 千克' : locale === 'zh-Hant' ? '自重加 9.9 磅' : 'Bodyweight plus 9.9 pounds';
  expect(renderer.root.findAllByProps({ accessibilityLabel: spoken }).length).toBeGreaterThan(0);
});

test('137 folded BW loads allow breaks after slashes and speak the full name', async () => {
  serveBench([bodyweightSet, bodyweightSet, bodyweightSet]);
  serveBenchLogs([null, '5', '10'].map(weight_kg => ({ weight_kg, reps: 10 })));
  await mount();
  await expandFirst();
  const header = `all-day-exercise-${plan.days[0].exercises[0].id}`;
  await pressControl(header);
  expect(copy()).toContain('BW+0/\u200b5/\u200b10');
  expect(control(header).props.accessibilityLabel).toContain('Bodyweight+0/5/10');
});

test('137 fixed, free, range, percentage and top-set drop keep their weight cells and targets', async () => {
  serveBench([
    { load_mode: 'fixed_weight', target_weight: '100', target_rpe: null },
    { load_mode: 'free_weight', target_rpe: null, coach_note: '自重' },
    { load_mode: 'weight_range', weight_low: '80', weight_high: '85' },
    { load_mode: 'pct', target_pct: '75', target_weight: '90', target_rpe: null },
    { load_mode: 'free_weight', top_set_drop_kg: '5', target_rpe: null },
  ]);
  await mount();
  await expandFirst();
  expect(sheetRows().map(row => renderer.root.findByProps({ testID: `all-day-weight-${row.stableSetId}` }).props.children))
    .toEqual(['100', '—', '80', '90', 'Top set −5']);
  expect(copy()).toEqual(expect.arrayContaining(['Target 80–85 kg · RPE 8', 'Target 90 kg · 75% · 1RM']));
  expect(copy()).not.toContain('＋ kg');
  await press('Edit set 1');
  expect(copy()).toContain('Weight kg');
  await pressPad('6');
  await pressPad('Backspace');
  await pressPad('Hide keyboard');
  expect(sheetRows()[0].weightText).toBe('6');
});

test('137 a warm-up added to bodyweight keeps the regular pad and unit', async () => {
  serveBench([bodyweightSet]);
  await mount();
  await expandFirst();
  await press('Add warm-up set');
  expect(copy()).toContain('Weight kg');
  await pressPad('Hide keyboard');
  const warmup = renderer.root.findAllByType(FeedbackPressable).find(button => button.props.accessibilityLabel === 'Warm-up set 1')!;
  expect(warmup.findAllByType(Text).map(node => node.props.children)).toEqual(['—', 'kg']);
});

test('137 R1 adding a bodyweight set copies the preceding load and reps but no coach target', async () => {
  setLocaleOverride('zh');
  serveBench([{ ...bodyweightSet, target_weight: '5' }, { ...bodyweightSet, target_weight: '10' }]);
  await mount();
  await expandFirst();
  await press(`＋ ${t('student.added.addSet')}`);
  expectBenchWeightEditor('第 3 组', '额外负重 kg');
  const field = renderer.root.findAllByType(FeedbackPressable).find(button => button.props.accessibilityLabel === 'weight')!;
  expect(field.findByType(Text).props.children).toBe('10');
  await pressPad('收起键盘');
  const extra = sheetRows()[2];
  expect(extra).toMatchObject({ kind: 'extra', weightText: '10', repsText: '10', rpeText: '' });
  expect(extra.planSet.load_mode).toBeUndefined();
  const row = renderer.root.findByProps({ testID: `all-day-row-${extra.stableSetId}` });
  const values = row.findAllByType(Text).flatMap(node => node.props.children).filter(value => typeof value === 'string');
  expect(values).toEqual(expect.arrayContaining(['自重', '+10', ' kg', 'RPE —']));
  expect(values).not.toContain('RIR 2');
  expect(logBodies()).toHaveLength(0);
  await pressControl(`all-day-exercise-${extra.exercise.id}`);
  expect(copy().map(text => text.replaceAll('\u200b', ''))).toContain('自重+5/10/10');
});

test('137 R1 a restored extra follows the last legacy bodyweight set, edits without gold and clears to null', async () => {
  serveBench([{ ...bodyweightSet, load_mode: null, target_value: '10', coach_note: '自重' }]);
  serveBenchLogs([{ set_index: 1, is_warmup: true, weight_kg: '20' },
    { set_index: 2, weight_kg: '55', reps: 10, rpe: null }]);
  await mount();
  await expandFirst();
  const extra = sheetRows().find(row => row.kind === 'extra')!;
  const row = () => renderer.root.findByProps({ testID: `all-day-row-${extra.stableSetId}` });
  const labels = () => row().findAllByType(FeedbackPressable).map(button => button.props.accessibilityLabel);
  expect(labels()).toContain('Bodyweight plus 55 kilograms');
  await press('Bodyweight plus 55 kilograms');
  expectBenchWeightEditor('Set 2', 'Extra weight kg');
  await pressPad('1');
  await pressPad('0');
  await pressPad('Hide keyboard');
  expect(labels()).toContain('Bodyweight plus 10 kilograms');
  const added = row().findAllByType(Text).find(text => [text.props.children].flat()[0] === '+10')!;
  expect(StyleSheet.flatten(added.props.style).color).toBe(resolveColors('light').textPrimary);
  expect(copy()).not.toContain('was 55');
  await press('Bodyweight plus 10 kilograms');
  await pressPad('Backspace');
  await pressPad('Backspace');
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ plan_exercise_id: extra.exercise.id, set_index: 2,
    weight_kg: null, reps: 10, rpe: null, actual_rir: null, completed: true });
  expect(labels()).toContain('Bodyweight, add weight');
});

test('137 R1 keypad add uses bodyweight for extras only when the last prescription does', async () => {
  serveBench([bodyweightSet, { load_mode: 'fixed_weight', target_weight: '80', target_rpe: null }]);
  await mount();
  await expandFirst();
  await press('Bodyweight, add weight');
  await pressPad('Add set');
  expectBenchWeightEditor('Set 3', 'Weight kg');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('80');
  await pressPad('Hide keyboard');
  await press('Edit set 3');
  expect(copy()).toContain('Weight kg');
});

test('137 R1 keypad add on a bodyweight exercise copies the load in lb and leaves student-added exercises alone', async () => {
  serveBench([{ ...bodyweightSet, target_weight: '10' }], { unit_preference: 'lb' });
  await mount();
  await expandFirst();
  await press('Bodyweight plus 22 pounds');
  await pressPad('Add set');
  expectBenchWeightEditor('Set 2', 'Extra weight lb');
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('22');
  await pressPad('Hide keyboard');
  await act(async () => renderer.root.findByType(AllDayBody).props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onConfirm(['60000000-0000-4000-8000-000000000009']));
  const added = renderer.root.findByType(AllDayBody).props.sheet.exercises.at(-1);
  await expandExercise(added.exercise.id);
  await press('Edit set 1');
  await pressPad('Add set');
  expect(copy()).toContain('Weight lb');
  expect(copy()).not.toContain('Extra weight lb');
});

test('134D0 after a failed whole check, individual results recover and green toggles only the rows', async () => {
  const { first } = serveTwoExercises();
  await mount();
  const check = 'all-day-check-' + first.id;
  const header = 'all-day-exercise-' + first.id;
  jest.spyOn(SetSyncQueue.prototype, 'enqueue').mockRejectedValueOnce(new Error('storage'));
  await pressControl(check);
  expect(control(check).props.accessibilityState.checked).toBe(false);
  expect(control(header).props.accessibilityState.expanded).toBe(true);
  await pressControl('all-day-result-' + first.sets[0].id);
  expect(control(check).props.accessibilityState.checked).toBe(true);
  for (const expanded of [false, true]) {
    await pressControl(check);
    expect(control(header).props.accessibilityState.expanded).toBe(expanded);
    expect(control(check).props.accessibilityState.checked).toBe(true);
    expect(sheetRows()[0].status).toBe('complete');
  }
  expect(SetSyncQueue.prototype.enqueue).toHaveBeenCalledTimes(2);
});

test('134D0 unfinished exercise is an empty circle, only a finished one has a white tick', async () => {
  const { first } = serveTwoExercises();
  await mount();
  const id = 'all-day-check-' + first.id;
  expect(control(id).props.accessibilityLabel).toBe(t('training.allDay.completeExercise'));
  expect(control(id).findAllByType(MaterialCommunityIcons)).toHaveLength(0);
  await pressControl(id);
  expect(control(id).props.accessibilityLabel).toBe(t('training.allDay.expand'));
  expect(control(id).findByType(MaterialCommunityIcons).props).toMatchObject({ name: 'check', color: '#FFFFFF' });
});

const openBlocks = () => renderer.root.findByType(AllDayBody).props.sheet.exercises
  .filter((block: { collapsed: boolean }) => !block.collapsed)
  .map((block: { exercise: { id: string } }) => block.exercise.id);
const elapse = async (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

test('134D0 rapid results wait for storage, keep the note and rest, then advance once', async () => {
  AppState.currentState = 'active';
  const { first, second } = serveTwoExercises();
  const extra = { ...first.sets[0], id: '70000000-0000-4000-8000-000000000009', set_number: 2, rest_seconds: 120 };
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: '90000000-0000-4000-8000-00000000000' + (options?.body as { set_index: number }).set_index, logged_at: new Date().toISOString() } as never
    : request(path, options));
  servedPlan.days[0].exercises[0] = { ...first, notes: 'Full depth', sets: [...first.sets, extra] };
  await mount();
  jest.useFakeTimers();
  const release = blockNextSetSave();
  await act(async () => {
    for (const set of [first.sets[0], extra]) control('all-day-result-' + set.id).props.onPress();
  });
  await elapse(700);
  expect(openBlocks()).toEqual([first.id]);
  await act(async () => release());
  expect(control('all-day-check-' + first.id).props.accessibilityState.checked).toBe(true);
  await elapse(550);
  expect(openBlocks()).toEqual([first.id]);
  expect(renderer.root.findAllByProps({ testID: 'all-day-note-' + first.id }).find(n => n.props.style)!.props.style.backgroundColor).toBe(resolveColors('light').coachNoteBase);
  await elapse(75);
  expect(openBlocks()).toEqual([second.id]);
  expect(ring().props.accessibilityLabel).toBe(t('training.restRing.expand'));
  await pressControl('all-day-exercise-' + first.id);
  await pressControl('all-day-result-' + extra.id);
  await elapse(800);
  expect(openBlocks()).toEqual([first.id]);
});

test.each(['single', 'batch'])('134D0 %s wraps from the last exercise to the first unfinished', async path => {
  const { first, second } = serveTwoExercises();
  await mount();
  await expandExercise(second.id);
  jest.useFakeTimers();
  await pressControl(path === 'batch' ? 'all-day-check-' + second.id : 'all-day-result-' + second.sets[0].id);
  if (path === 'single') await elapse(620);
  expect(openBlocks()).toEqual([first.id]);
});

test('134D0 checking the last prescribed row leaves a copied extra open for recording', async () => {
  const { first } = serveTwoExercises();
  await mount();
  await press('＋ Add set'); await press('Hide keyboard');
  jest.useFakeTimers();
  await pressControl('all-day-result-' + first.sets[0].id);
  await elapse(650);
  expect(openBlocks()).toEqual([first.id]);
  expect(control('all-day-check-' + first.id).props.accessibilityState.checked).toBe(true);
});

test('134D0 tapping the set circle with the weight keypad open saves the edit and advances', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  await press('Edit set 1');
  await press('9'); await press('0');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
  jest.useFakeTimers();
  await pressControl('all-day-result-' + first.sets[0].id);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(sheetRows()[0]).toMatchObject({ weightText: '90', status: 'complete' });
  expect(openBlocks()).toEqual([first.id]);
  await elapse(620);
  expect(openBlocks()).toEqual([second.id]);
});

test.each(['edit', 'video', 'note', 'finish', 'collapse', 'clear', 'blur', 'other'])(
  '134D0 %s interrupts the pending automatic switch even after the interaction ends', async action => {
    const { first, second } = serveTwoExercises();
    const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/bind-requests/mine'
      ? { bind_request: { status: 'accepted', coach_id: 'coach' } } as never : request(path, options));
    await mount();
    const cleanups: (() => void)[] = [];
    if (action === 'blur') await act(async () => {
      for (const [focus] of [...jest.mocked(useFocusEffect).mock.calls]) {
        const cleanup = focus();
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      }
    });
    jest.useFakeTimers();
    const set = 'all-day-result-' + first.sets[0].id;
    await pressControl(set);
    await elapse(150);
    if (action === 'edit') { await press('Edit set 1'); await press('Hide keyboard'); }
    if (action === 'video') {
      for (const active of [true, false]) await act(async () => renderer.root.findByType(VideoAttachmentControls).props.onActivityChange(first.sets[0].id, active));
    }
    if (action === 'note') {
      await act(async () => renderer.root.findByType(AllDayBody).props.onNote(sheetRows()[0]));
      await act(async () => renderer.root.findByType(ExerciseNoteSheet).props.onClose());
    }
    if (action === 'finish') { await pressControl('finish-workout'); await press('Keep training'); }
    if (action === 'collapse') await pressControl('all-day-exercise-' + first.id);
    if (action === 'other') { await expandExercise(second.id); await expandFirst(); }
    if (action === 'clear') { await pressControl(set); await pressControl(set); }
    if (action === 'blur') await act(async () => cleanups.forEach(blur => blur()));
    await elapse(650);
    expect(openBlocks()).toEqual(['blur', 'collapse'].includes(action) ? [] : [first.id]);
  },
);

test('134D0 a refresh supplying the other result during a slow save still advances from 2/2', async () => {
  const { first, second } = serveTwoExercises();
  const extra = { ...first.sets[0], id: '70000000-0000-4000-8000-000000000009', set_number: 2 };
  servedPlan.days[0].exercises[0] = { ...first, sets: [...first.sets, extra] };
  await mount();
  const release = blockNextSetSave();
  await pressControl('all-day-result-' + first.sets[0].id);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.includes('/sets?')
    ? { logs: [{ ...recordedSet(first), set_index: 1 }] } as never : request(path, options));
  await act(async () => { await client.invalidateQueries({ queryKey: ['set-logs'] }); await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(sheetRows()[1].status).toBe('complete');
  jest.useFakeTimers();
  await act(async () => release());
  await elapse(650);
  expect(control('all-day-check-' + first.id).props.accessibilityState.checked).toBe(true);
  expect(openBlocks()).toEqual([second.id]);
});

test('134D0 a slow clear does not cancel the next check on the same set', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  const result = 'all-day-result-' + first.sets[0].id;
  await pressControl(result); await pressControl(result);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.spyOn(trainingE1RMRepository, 'removeSetLog').mockImplementationOnce(async () => wait);
  jest.useFakeTimers();
  await pressControl(result);
  expect(sheetRows()[0].status).toBe('pending');
  await pressControl(result);
  await act(async () => release());
  await elapse(650);
  expect(sheetRows()[0].status).toBe('complete');
  expect(openBlocks()).toEqual([second.id]);
});

test('134D0 finishing the day one set at a time leaves all rows folded under the reward', async () => {
  await mount();
  jest.useFakeTimers();
  await press('Complete set 1');
  await elapse(650);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(1);
  expect(openBlocks()).toEqual([]);
});

test('134D0 a save from a cancelled advance cannot end the next one', async () => {
  const { first, second } = serveTwoExercises();
  const last = { ...first.sets[0], id: '70000000-0000-4000-8000-000000000009', set_number: 2 };
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: '90000000-0000-4000-8000-00000000000' + (options?.body as { set_index: number }).set_index, logged_at: new Date().toISOString() } as never
    : request(path, options));
  servedPlan.days[0].exercises[0] = { ...first, sets: [...first.sets, last] };
  await mount();
  jest.useFakeTimers();
  const release = blockNextSetSave();
  await pressControl('all-day-result-' + first.sets[0].id);
  // Folding and reopening cancels the first tap's advance while its save is still running.
  await pressControl('all-day-exercise-' + first.id); await pressControl('all-day-exercise-' + first.id);
  await pressControl('all-day-result-' + last.id);
  await act(async () => release());
  await elapse(650);
  expect(sheetRows().slice(0, 2).map(row => row.status)).toEqual(['complete', 'complete']);
  expect(openBlocks()).toEqual([second.id]);
});

test('134D0 a double tap on the last set still advances', async () => {
  const { first, second } = serveTwoExercises();
  await mount();
  jest.useFakeTimers();
  const tap = control('all-day-result-' + first.sets[0].id).props.onPress;
  await act(async () => { tap(); tap(); });
  await elapse(650);
  expect(sheetRows()[0].status).toBe('complete');
  expect(openBlocks()).toEqual([second.id]);
});

test('134D0 a set recorded elsewhere takes over from a whole check that is still saving', async () => {
  const { first, second } = serveTwoExercises();
  const copy = (n: number) => {
    const id = `5000000${n}-0000-4000-8000-000000000001`;
    return { ...first, id, sort_order: n, sets: [{ ...first.sets[0], id: `7000000${n}-0000-4000-8000-000000000001`, plan_exercise_id: id }] };
  };
  servedPlan = { ...servedPlan, days: [{ ...servedPlan.days[0], exercises: [first, second, copy(2), copy(3)] }] };
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let saved = 0;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-00000000000${saved += 1}`, logged_at: new Date().toISOString() } as never : request(path, options));
  await mount();
  jest.useFakeTimers();
  const release = blockNextSetSave();
  await pressControl('all-day-check-' + first.id);
  await pressControl('all-day-exercise-' + copy(2).id);
  await pressControl('all-day-result-' + copy(2).sets[0].id);
  await act(async () => release());
  await elapse(100);
  expect(openBlocks()).toEqual([copy(2).id]);
  await elapse(650);
  expect(openBlocks()).toEqual([copy(3).id]);
});

test.each(['fails again', 'succeeds'])('134D0 a whole check retries a set whose slow write failed ahead of it and %s', async retry => {
  const { first, second } = serveTwoExercises();
  const last = { ...first.sets[0], id: '70000000-0000-4000-8000-000000000009', set_number: 2 };
  servedPlan.days[0].exercises[0] = { ...first, sets: [...first.sets, last] };
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let saved = 0;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-00000000000${saved += 1}`, logged_at: new Date().toISOString() } as never : request(path, options));
  await mount();
  const original = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
  const gate = () => { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); return { open, wait }; };
  const firstWrite = gate(), secondWrite = gate();
  let failures = 0;
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value, callback) => {
    if (key.startsWith('training.set-sync.')) {
      const pending: { request?: { set_index: number } }[] = JSON.parse(value).pending ?? [];
      if (pending.some(entry => entry.request?.set_index === 1)) {
        await secondWrite.wait;
        if (!failures || retry === 'fails again') { failures += 1; throw new Error('disk'); }
      } else if (pending.length) await firstWrite.wait;
    }
    return original(key, value, callback);
  });
  try {
    jest.useFakeTimers();
    await act(async () => { for (const set of [first.sets[0], last]) control('all-day-result-' + set.id).props.onPress(); });
    await pressControl('all-day-check-' + first.id);
    await act(async () => firstWrite.open());
    await elapse(20);
    // Both rows now read as done, but the second one is not on disk yet.
    expect(sheetRows().slice(0, 2).map(row => row.status)).toEqual(['complete', 'complete']);
    await act(async () => secondWrite.open());
    await elapse(800);
    expect(failures).toBeGreaterThan(0);
    expect(openBlocks()).toEqual([retry === 'succeeds' ? second.id : first.id]);
  } finally { jest.mocked(AsyncStorage.setItem).mockImplementation(original); }
});

test('134D0 an added set is recorded by unchecking and checking a finished exercise, then it moves on', async () => {
  const { first, second } = serveTwoExercises();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let saved = 0;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/sets/log'
    ? { id: `90000000-0000-4000-8000-00000000000${saved += 1}`, logged_at: new Date().toISOString() } as never : request(path, options));
  await mount();
  const check = 'all-day-check-' + first.id;
  await pressControl(check);
  await expandExercise(first.id);
  await press('＋ Add set'); await press('Hide keyboard');
  expect(control(check).props.accessibilityState.checked).toBe(true);
  await pressControl(check);
  expect(control(check).props.accessibilityState.checked).toBe(false);
  expect(openBlocks()).toEqual([first.id]);
  await pressControl(check);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  const written = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/sets/log')
    .map(([, options]) => (options?.body as { set_index: number }).set_index);
  expect(written).toContain(1);
  expect(control(check).props.accessibilityState.checked).toBe(true);
  expect(openBlocks()).toEqual([second.id]);
});

// Mirrors the backend: one row per exercise and set index, and a later write to the same index replaces it.
const serveStoredSets = () => {
  const rows = new Map<string, Record<string, unknown> & { set_index: number; weight_kg: string | null }>();
  const offline = new Set<string>();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if ([...offline].some(part => path.includes(part))) throw new Error('Offline');
    if (path === '/sets/log') {
      const body = options?.body as { plan_exercise_id: string; set_index: number; weight_kg: string | null; logged_date?: string };
      const key = `${body.plan_exercise_id}:${body.set_index}`;
      const saved = { id: rows.get(key)?.id ?? `90000000-0000-4000-8000-00000000000${rows.size + 1}`, logged_at: new Date().toISOString() };
      rows.set(key, { ...recordedSet(servedPlan.days[0].exercises[0]), ...body, ...saved });
      return saved as never;
    }
    if (path.includes('/sets?')) return { logs: [...rows.values()] } as never;
    return request(path, options);
  });
  const weights = () => Object.fromEntries([...rows.values()].map(row => [row.set_index, row.weight_kg]));
  return { offline, weights };
};
const addSetWeighing = async (weight: string) => {
  await press('＋ Add set');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText(weight));
  await press('Hide keyboard');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
};
const restartApp = async () => {
  await act(async () => renderer.unmount()); client.clear();
  const user = useSessionStore.getState().user;
  useSessionStore.setState({ user: null }); useSessionStore.setState({ user });
  await mount();
};

const receiptExercises = () => Object.values(accountSetSync(studentId).queue.snapshot().confirmed)
  .map(entry => entry.log.plan_exercise_id);

test.each(['/onboarding', '/exercises', `/students/${studentId}/plans`])('134 slot an added set recorded while %s is down is still there after an offline restart', async down => {
  const server = serveStoredSets();
  await saveWorkoutSnapshot(studentId, servedPlan, []);
  server.offline.add(down);
  await mount(); await expandFirst();
  await addSetWeighing('90');
  expect(server.weights()).toEqual({ 1: '90' });

  server.offline.add('/sets?');
  await restartApp(); await expandFirst();
  expect(sheetRows().filter(row => row.kind === 'extra').map(row => row.weightText)).toEqual(['90']);
  await addSetWeighing('100');
  expect(server.weights()).toEqual({ 1: '90', 2: '100' });
});

test('134 slot a failed snapshot write leaves the receipt available after an offline restart', async () => {
  const server = serveStoredSets();
  await mount(); await expandFirst();
  const write = jest.mocked(AsyncStorage.setItem).getMockImplementation()!;
  let failed = false;
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value, callback) => {
    if (!failed && key.startsWith('training.workout-snapshot.') && JSON.parse(value)?.logs.length) {
      failed = true;
      throw new Error('disk full');
    }
    return write(key, value, callback);
  });
  try { await addSetWeighing('90'); }
  finally { jest.mocked(AsyncStorage.setItem).mockImplementation(write); }
  expect(failed).toBe(true);
  expect(receiptExercises()).toEqual([plan.days[0].exercises[0].id]);
  server.offline.add('/sets?');
  await restartApp(); await expandFirst();
  expect(sheetRows().filter(row => row.kind === 'extra').map(row => row.weightText)).toEqual(['90']);
});

test('134 slot browsing another plan retires only its own receipt from a mixed response', async () => {
  const { first, second } = serveTwoExercises();
  servedPlan = plan;
  const id = '30000000-0000-4000-8000-000000000001';
  const dayId = '40000000-0000-4000-8000-000000000001';
  const next = { ...plan, id, start_date: '2026-10-01', days: [{ ...plan.days[0], id: dayId, plan_id: id,
    exercises: [{ ...second, plan_day_id: dayId }] }] };
  const server = serveStoredSets();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/plan-handoff')) return { current_plan_id: plan.id, plans: [plan, next].map((p, i) => ({
      ...p, total_training_days: 1, completed_training_days: 0, handoff_status: i ? 'upcoming' : 'current',
    })) } as never;
    if (path === `/plans/${id}`) return next as never;
    return request(path, options);
  });
  await mount(); await expandFirst();
  server.offline.add('/sets?');
  await addSetWeighing('90');
  expect(receiptExercises()).toEqual([first.id]);
  server.offline.delete('/sets?');
  await press(t('student.trainingWeekStrip.next'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); });
  await expandExercise(second.id);
  await addSetWeighing('100');
  expect(authenticatedRequest).toHaveBeenCalledWith('/sets/log', expect.objectContaining({
    body: expect.objectContaining({ plan_exercise_id: second.id, weight_kg: '100' }),
  }));
  expect(receiptExercises()).toEqual([first.id]);
  expect((await readWorkoutSnapshot(studentId))?.plan.id).toBe(plan.id);
});

test('134 slot a successful snapshot keeps the added set and retires its receipt', async () => {
  serveStoredSets();
  await mount(); await expandFirst();
  await addSetWeighing('90');
  expect((await readWorkoutSnapshot(studentId))?.logs).toMatchObject([{ set_index: 1, weight_kg: '90' }]);
  expect(receiptExercises()).toEqual([]);
});

test('134 slot a plan list with no current plan clears the snapshot', async () => {
  await saveWorkoutSnapshot(studentId, plan);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.endsWith('/plan-handoff') ? { current_plan_id: null, plans: [] } as never : request(path, options));
  await mount();
  expect(await readWorkoutSnapshot(studentId)).toBeNull();
});

test('134 slot a finished cycle still on screen retires its receipts without a snapshot', async () => {
  const server = serveStoredSets();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let current: string | null = plan.id;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.endsWith('/plan-handoff')
    ? { current_plan_id: current, plans: [{ ...plan, total_training_days: 1, completed_training_days: 0, handoff_status: current ? 'current' : 'past' }] } as never
    : request(path, options));
  await mount(); await expandFirst();
  server.offline.add('/sets?');
  await addSetWeighing('90');
  expect(receiptExercises()).toHaveLength(1);
  current = null;
  server.offline.delete('/sets?');
  await act(async () => { await client.invalidateQueries(); await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(receiptExercises()).toEqual([]);
  expect(await readWorkoutSnapshot(studentId)).toBeNull();
});

async function mountForReplay() {
  await act(async () => { renderer = create(<SafeAreaInsetsContext.Provider value={{ top: 22, bottom: 24, left: 0, right: 0 }}>
    <QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>
  </SafeAreaInsetsContext.Provider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
}

function serveBoundReplay() {
  const days = serveFinishDays();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/bind-requests/mine'
    ? { bind_request: { status: 'accepted', coach_id: 'coach' } } as never : request(path, options));
  return days;
}

test.each(['set', 'exercise', 'index'])('136R2 refreshed %s makes missing-file recovery read-only', async change => {
  const { day } = serveBoundReplay();
  await mountForReplay();
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed',
  } } }));
  await press('Not uploaded');
  await pressControl('replay-retry');
  expect(copy()).toContain(t('student.videoDelivery.missingTitle'));
  const exercise = day.exercises[0];
  const first = exercise.sets[0];
  const other = { ...first, id: '70000000-0000-4000-8000-000000000009' };
  const edited = change === 'exercise' ? { ...exercise, exercise_id: '50000000-0000-4000-8000-000000000009' }
    : { ...exercise, sets: change === 'set' ? [other] : [other, { ...first, set_number: first.set_number + 1 }] };
  await act(async () => {
    client.setQueryData(planKeys.detail(plan.id), { ...servedPlan, days: [{ ...day, exercises: [edited] }] });
    await new Promise(resolve => setTimeout(resolve, 15));
  });
  expect(renderer.root.findAllByType(VideoPlayback)).toHaveLength(1);
  expect(copy()).not.toContain(t('student.videoDelivery.missingTitle'));
  for (const action of ['replace', 'retry', 'delete']) expect(renderer.root.findAllByProps({ testID: 'replay-' + action })).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === '/sets/log')).toBe(false);
});

function expectVideoFailureAlert() {
  expect(Alert.alert).toHaveBeenCalledWith(
    '',
    t('student.videoAttachmentViewModel.copy001'),
    [expect.objectContaining({ text: t('student.cameraRecorderView.copy005'), onPress: expect.any(Function) })],
    expect.objectContaining({ onDismiss: expect.any(Function) }),
  );
}

test('136R2 reopened replay shares pending delete and receives its failure', async () => {
  serveBoundReplay();
  let fail!: () => void;
  const remove = jest.spyOn(uploadsRepository, 'remove').mockImplementationOnce(() => new Promise<void>((_, reject) => {
    fail = () => reject(new Error('offline'));
  }));
  jest.spyOn(uploadsRepository, 'url').mockResolvedValue({ url: 'https://video.test/clip.mp4', expires_in: 900 });
  await mountForReplay();
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log', attachmentId: 'clip',
  } } }));
  await press('Delivered to coach');
  await press('Delete');
  await pressControl('replay-confirm-delete');
  await press(t('chat.closePlayback'));
  await press('Delivered to coach');
  try {
    for (const action of ['replace', 'delete']) expect(control('replay-' + action).props.disabled).toBe(true);
    await pressControl('replay-delete');
    expect(renderer.root.findAllByProps({ testID: 'replay-confirm-delete' })).toHaveLength(0);
  } finally { await act(async () => { fail(); }); }
  expect(remove).toHaveBeenCalledTimes(1);
  expectVideoFailureAlert();
  expect(control('replay-delete').props.disabled).toBe(false);
  expect(renderer.root.findAllByType(VideoPlayback)).toHaveLength(1);
});

test('136R3 a delete that fails after the replay closed still tells the student', async () => {
  serveBoundReplay();
  let fail!: () => void;
  jest.spyOn(uploadsRepository, 'remove').mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = () => reject(new Error('offline')); }));
  jest.spyOn(uploadsRepository, 'url').mockResolvedValue({ url: 'https://video.test/clip.mp4', expires_in: 900 });
  await mountForReplay();
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log', attachmentId: 'clip',
  } } }));
  await press('Delivered to coach');
  await press('Delete');
  await pressControl('replay-confirm-delete');
  await press(t('chat.closePlayback'));
  jest.mocked(Alert.alert).mockClear();
  await act(async () => { fail(); });
  expectVideoFailureAlert();
});

test('136 reopened replay closes when the first delete finally removes the record', async () => {
  const { next } = serveBoundReplay();
  let finish!: () => void;
  const remove = jest.spyOn(uploadsRepository, 'remove').mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  jest.spyOn(uploadsRepository, 'url').mockResolvedValue({ url: 'https://video.test/clip.mp4', expires_in: 900 });
  await mountForReplay();
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log', attachmentId: 'clip',
  } } }));
  await press('Delivered to coach');
  await press('Delete');
  await pressControl('replay-confirm-delete');
  expect(remove).toHaveBeenCalledWith('clip');
  await press(t('chat.closePlayback'));
  expect(renderer.root.findAllByType(VideoPlayback)).toHaveLength(0);
  await press('Delivered to coach');
  expect(renderer.root.findAllByType(VideoPlayback)).toHaveLength(1);
  try {
    await act(async () => useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId: next.id } }));
    await act(async () => { finish(); });
    expect(useVideoUploadStore.getState().records[studentId + ':' + id]).toBeUndefined();
    expect(renderer.root.findAllByType(VideoPlayback)).toHaveLength(0);
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(next.id);
  } finally { act(() => useStudentTabsStore.setState({ videoNotificationDay: null })); }
});

test('135 on an old day only the clip of a set recorded today can be replaced or deleted', async () => {
  serveBoundReplay();
  serveBench([{}, {}]);
  const old = pastWorkout();
  servedPlan = { ...servedPlan, trainee_id: studentId };
  serveBenchLogs([{ logged_date: '2026-09-07' }, { logged_date: gymDayToday() }]);
  await mountForReplay();
  await act(async () => renderer.root.findByType(TrainingWeekStrip).props.onSelect(old.id));
  await act(async () => useVideoUploadStore.setState({ records: Object.fromEntries(sheetRows().map(row =>
    [studentId + ':' + row.stableSetId, { ...EMPTY_VIDEO_UPLOAD, status: 'failed' as const, setLogId: row.sourceLog!.id }])) }));
  const writable = async (index: number) => {
    await act(async () => renderer.root.findByType(AllDayBody).props.onReplay(sheetRows()[index]));
    const replay = renderer.root.findAllByType(VideoAttachmentControls).find(node => node.props.canWriteReplay)!;
    const result = replay.props.canWriteReplay();
    expect(replay.props.editable).toBe(result);
    await act(async () => replay.props.closeReplay());
    return result;
  };
  expect(await writable(0)).toBe(false);
  expect(await writable(1)).toBe(true);
});

test('136 replay survives collapse and defers a notification jump until close', async () => {
  const { day, next } = serveFinishDays();
  await mountForReplay();
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: 'log',
  } } }));
  await press(t('student.videoDelivery.notUploaded'));
  const replay = renderer.root.findByType(VideoPlayback);
  try {
    await pressControl('all-day-exercise-' + day.exercises[0].id);
    await act(async () => useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId: next.id } }));
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(day.id);
    expect(renderer.root.findByType(VideoPlayback)).toBe(replay);
    await act(async () => replay.props.onClose());
    expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(next.id);
  } finally { act(() => useStudentTabsStore.setState({ videoNotificationDay: null })); }
});

test('136 the pending reward waits for the replay window before mounting', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { day } = serveFinishDays();
  await mountForReplay();
  await press('Complete set 1');
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log', attachmentId: 'clip',
  } } }));
  await press(t('student.videoAttachmentV3Controls.copy006'));
  const replay = renderer.root.findByType(VideoPlayback);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(renderer.root.findByType(VideoPlayback)).toBe(replay);
  await act(async () => replay.props.onClose());
  expect(renderer.root.findByType(WorkoutCompletionFlowView).props.dayId).toBe(day.id);
});

test.each(['another day', 'nothing'])('136R3 a reward earned before the replay is dropped when the plan leaves %s', async left => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { next } = serveFinishDays();
  await mountForReplay();
  await press('Complete set 1');
  await expandFirst();
  const id = sheetRows()[0].stableSetId;
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log', attachmentId: 'clip',
  } } }));
  await press(t('student.videoAttachmentV3Controls.copy006'));
  const replay = renderer.root.findByType(VideoPlayback);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  servedPlan = { ...servedPlan, days: left === 'nothing' ? [] : [next] };
  await act(async () => { client.setQueryData(planKeys.detail(plan.id), servedPlan); await new Promise(resolve => setTimeout(resolve, 15)); });
  await act(async () => replay.props.onClose());
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  // A reward nobody can see must not keep the page locked.
  if (left === 'nothing') {
    jest.mocked(authenticatedRequest).mockClear();
    const { refreshControl } = renderer.root.findAllByType(ScrollView).find(node => node.props.refreshControl)!.props;
    await act(async () => { refreshControl.props.onRefresh(); await new Promise(resolve => setTimeout(resolve, 15)); });
    expect(authenticatedRequest).toHaveBeenCalled();
  }
  servedPlan = { ...servedPlan, days: [next] };
  await act(async () => { client.setQueryData(planKeys.detail(plan.id), servedPlan); await new Promise(resolve => setTimeout(resolve, 15)); });
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(next.id);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await press('Complete set 1');
  expect(logBodies()).toContainEqual(expect.objectContaining({ plan_exercise_id: next.exercises[0].id }));
});

test.each([['added', 'replaced'], ['added', 'synced then replaced'], ['added', 'deleted'], ['prescribed', 'replaced']])(
  '136R3 the replay of an %s set stays read-only on its own numbers once the set is %s', async (kind, change) => {
  const { day } = serveBoundReplay();
  const exercise = day.exercises[0];
  const log = (id: string, weight: string) => ({ id, student_id: studentId, plan_day_id: day.id, set_index: 0, weight_kg: weight, reps: 5, rpe: '7',
    plan_exercise_id: kind === 'added' ? null : exercise.id, exercise_id: kind === 'added' ? '60000000-0000-4000-8000-000000000009' : exercise.exercise_id,
    adhoc: kind === 'added', completed: true, failed: false, assumed: false, logged_date: gymDayToday(), logged_at: new Date().toISOString() });
  const refresh = async () => { await act(async () => { await Promise.all(['set-logs', 'plans'].map(key => client.invalidateQueries({ queryKey: [key] }))); await new Promise(resolve => setTimeout(resolve, 60)); }); };
  const saved = '91000000-0000-4000-8000-000000000010';
  let logs = [log(change.startsWith('synced') ? 'local:pending' : saved, '90')];
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.includes('/sets?') ? { logs } as never : request(path, options));
  await mountForReplay();
  const body = renderer.root.findByType(AllDayBody);
  const block = body.props.sheet.exercises.at(kind === 'added' ? -1 : 0);
  await act(async () => body.props.onExpand(block.exercise.id));
  await act(async () => useVideoUploadStore.setState({ records: { [studentId + ':' + block.rows[0].stableSetId]: {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', localUri: 'file:///documents/a.mp4',
  } } }));
  await act(async () => body.props.onReplay(block.rows[0]));
  expect(renderer.root.findByType(VideoPlayback).props.badge.weightKg).toBe(90);
  expect(renderer.root.findAllByProps({ testID: 'replay-replace' })).not.toHaveLength(0);
  if (change.startsWith('synced')) {
    logs = [log(saved, '90')];
    await refresh();
    expect(renderer.root.findAllByProps({ testID: 'replay-replace' })).not.toHaveLength(0);
  }
  logs = change === 'deleted' ? [] : [log('91000000-0000-4000-8000-000000000011', '70')];
  if (kind === 'prescribed') servedPlan = { ...servedPlan, days: servedPlan.days.map(item => item.id !== day.id ? item
    : { ...item, exercises: [{ ...exercise, sets: [{ ...exercise.sets[0], id: '70000000-0000-4000-8000-000000000009' }] }] }) };
  await refresh();
  expect(renderer.root.findByType(VideoPlayback).props.badge.weightKg).toBe(90);
  for (const action of ['replace', 'retry', 'delete']) expect(renderer.root.findAllByProps({ testID: 'replay-' + action })).toHaveLength(0);
});

test('136R4 a first clip still goes to the set it was filmed for after another set takes the slot', async () => {
  const { day } = serveBoundReplay();
  const log = (id: string) => ({ id, student_id: studentId, plan_day_id: day.id, plan_exercise_id: null, exercise_id: '60000000-0000-4000-8000-000000000009',
    set_index: 0, weight_kg: '90', reps: 5, rpe: '7', adhoc: true, completed: true, failed: false, assumed: false,
    logged_date: gymDayToday(), logged_at: new Date().toISOString() });
  let logs = [log('91000000-0000-4000-8000-000000000010')];
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.includes('/sets?') ? { logs } as never : request(path, options));
  await mountForReplay();
  const body = () => renderer.root.findByType(AllDayBody);
  // The camera keeps the callback and row it was opened with while the clip is copied.
  const { ensureSetLog } = body().props;
  const filmed = body().props.sheet.exercises.at(-1).rows[0];
  logs = [log('91000000-0000-4000-8000-000000000011')];
  await act(async () => { await client.invalidateQueries({ queryKey: ['set-logs'] }); await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(body().props.sheet.exercises.at(-1).rows[0].sourceLog.id).toBe('91000000-0000-4000-8000-000000000011');
  await expect(ensureSetLog(filmed)).resolves.toBe('91000000-0000-4000-8000-000000000010');
});

test.each(['receipt', 'server list'])('136R5 a clip copied across the sync finds its failed set in the %s without saving it again', async source => {
  const { day } = serveBoundReplay();
  const exercise = day.exercises[0];
  const failed = { id: 'local:pending', student_id: studentId, plan_day_id: day.id, plan_exercise_id: exercise.id, exercise_id: exercise.exercise_id, set_index: 0,
    weight_kg: '90', reps: 5, rpe: '7', adhoc: false, completed: false, failed: true, assumed: false, logged_date: gymDayToday(), logged_at: new Date().toISOString() };
  const saved = { ...failed, id: '91000000-0000-4000-8000-000000000010' };
  let logs = [failed];
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.includes('/sets?') ? { logs } as never : request(path, options));
  await mountForReplay();
  const body = () => renderer.root.findByType(AllDayBody);
  // The replay closed during the copy, so its callback still holds the unsynced row.
  const { ensureSetLog } = body().props;
  const row = body().props.sheet.exercises[0].rows[0];
  expect(row.sourceLog.id).toBe('local:pending');
  if (source === 'server list') {
    logs = [saved];
    await act(async () => { await client.invalidateQueries({ queryKey: ['set-logs'] }); await new Promise(resolve => setTimeout(resolve, 60)); });
  } else {
    const queue = accountSetSync(studentId).queue;
    const snapshot = queue.snapshot();
    jest.spyOn(queue, 'snapshot').mockReturnValue({ ...snapshot, confirmed: { [row.stableSetId]: { stableSetId: row.stableSetId, remove: false, log: saved } as never } });
  }
  await expect(ensureSetLog(row)).resolves.toBe(saved.id);
  expect(logBodies()).toEqual([]);
});

const warmupPlan = (name = '90/90 呼吸', setCount = 14): PlanDetail => {
  const day = plan.days[0];
  const lift = day.exercises[0];
  const sets = Array.from({ length: setCount }, (_, index) => ({
    ...lift.sets[0], id: lift.sets[0].id.slice(0, -2) + String(index).padStart(2, '0'), set_number: index + 1,
  }));
  return {
    ...plan,
    days: [{ ...day, exercises: [{ ...lift, sets }], warmup: { keys: ['a'], done_at: null } }],
    warmup_contents: { a: { name: '通用热身', items: [
      { kind: 'heading', text: '呼吸与腹内压' },
      { kind: 'exercise', exercise_id: 'missing', name, volume: '5 次呼吸' },
    ] } },
  };
};
const warmupPath = '/plans/days/' + plan.days[0].id + '/warmup/complete';
const warmupModal = () => renderer.root.findAllByType(Modal).find(modal => modal.props.testID === 'pre-training-warmup');

test('139 finishing offline turns the entry green without changing 0/14, rest or set sync', async () => {
  setLocaleOverride('zh');
  servedPlan = warmupPlan();
  failCompletion = true;
  await mount();
  expectIdle();
  expect(copy()).toContain('0/14');
  expect(copy()).not.toContain(t('training.allDay.summary', [t('training.allDay.today'), 1]));
  await press('热身，1 项');
  expect(warmupModal()?.props.visible).toBe(true);
  expect(copy()).toContain('热身也是训练的一部分，热身做到位，\n正式组才能更好地发上力');
  expect(warmupModal()!.findAllByProps({ accessibilityRole: 'header' }).map(node => node.props.children)).toContain('呼吸与腹内压');
  expect(warmupModal()!.findAllByProps({ accessible: true, accessibilityLabel: '1，90/90 呼吸，5 次呼吸' }).length).toBeGreaterThan(0);
  expect(warmupModal()!.findByType(FinishWorkoutButton).props.progress).toBeUndefined();
  await press('热身完成');
  expect(warmupModal()).toBeUndefined();
  expect(copy()).toContain('0/14');
  expectIdle();
  expect(accountSetSync(studentId).queue.pending()).toHaveLength(0);
  expect(accountSetSync(studentId).gate.pendingDays()).toHaveLength(0);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.map(([path]) => path)
    .filter(path => path.endsWith('/complete') || path === '/sets/log')).toEqual([warmupPath]);
  expect(Alert.alert).not.toHaveBeenCalled();
  await press('热身，1 项，已完成');
  expect(copy()).toContain('热身已完成');
  expect(warmupModal()!.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  act(() => warmupModal()!.props.onRequestClose());
  expect(warmupModal()).toBeUndefined();
});

const warmupAttempts = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === warmupPath).length;
const expectWarmupGreen = () => expect(control('pre-warmup-entry').props.accessibilityLabel).toBe('Warm-up, 1 item, completed');

test('139 offline restart keeps green through a stale plan and retries on refresh and foreground', async () => {
  servedPlan = warmupPlan(undefined, 1);
  failCompletion = true;
  await mount();
  await press('Warm-up, 1 item');
  await press('Finish warm-up');
  expect(warmupAttempts()).toBe(1);
  const cached = await readWorkoutSnapshot(studentId);
  expect(cached?.plan.warmup_contents).toEqual(servedPlan.warmup_contents);
  act(() => renderer.unmount());
  client.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const listeners = jest.spyOn(AppState, 'addEventListener');
  await mount();
  expectWarmupGreen();
  const afterRestart = warmupAttempts();
  expect(afterRestart).toBeGreaterThan(1);
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.detail(plan.id) }); });
  expectWarmupGreen();
  expect(warmupAttempts()).toBeGreaterThan(afterRestart);
  const afterRefresh = warmupAttempts();
  await act(async () => { listeners.mock.calls.filter(([event]) => event === 'change').forEach(([, fn]) => fn('active')); });
  expect(warmupAttempts()).toBeGreaterThan(afterRefresh);
});

test('139 reconnect sends a pending warm-up once and keeps green through a late GET and offline restart', async () => {
  servedPlan = warmupPlan(undefined, 1);
  await AsyncStorage.setItem('training.pre-warmup.v1.' + studentId, JSON.stringify([servedPlan.days[0]]));
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let offline = true;
  const receipt = { warmup: { keys: ['a'], done_at: plan.created_at }, warmup_contents: servedPlan.warmup_contents };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path !== warmupPath) return original(path, options);
    if (offline) throw new Error('offline');
    return receipt as never;
  });
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  await mount();
  const beforeConnect = warmupAttempts();
  const connect = async (online: boolean) => act(async () => {
    network.mock.calls.forEach(([fn]) => fn({ type: online ? 'wifi' : 'none', isConnected: online,
      isInternetReachable: online, details: null } as Parameters<typeof fn>[0]));
  });
  await connect(false);
  offline = false;
  await connect(true);
  await connect(true);
  expect(warmupAttempts()).toBe(beforeConnect + 1);
  expectWarmupGreen();
  // A GET started before the POST can arrive late, with the original null done_at.
  await act(async () => {
    await client.refetchQueries({ queryKey: planKeys.detail(plan.id) });
    await new Promise(resolve => setTimeout(resolve, 25));
  });
  expect((await readWorkoutSnapshot(studentId))?.plan.days[0].warmup).toEqual(receipt.warmup);
  act(() => renderer.unmount());
  client.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  jest.mocked(authenticatedRequest).mockRejectedValue(new Error('offline'));
  await mount();
  expectWarmupGreen();
  expect(warmupAttempts()).toBe(beforeConnect + 1);
});

test('139 unchanged updated_at refreshes upcoming content, preserves frozen days and follows rebuilt IDs', async () => {
  const { day, next } = serveFinishDays();
  const done = { ...day, completed_at: plan.created_at, completion_source: 'manual' as const,
    warmup: { keys: ['frozen'], done_at: plan.created_at } };
  const planned = { ...next, warmup: { keys: ['a'], done_at: null } };
  const frozen = warmupPlan('Stored name').warmup_contents!.a;
  servedPlan = { ...plan, days: [done, planned], warmup_contents: { frozen, ...warmupPlan('First name').warmup_contents } };
  const select = async (id: string) => act(async () => { renderer.root.findByType(TrainingWeekStrip).props.onSelect(id); });
  await mount();
  await press('Warm-up, 1 item');
  expect(copy()).toContain('First name');
  await press('Back');
  await select(day.id);
  await press('Warm-up, 1 item, completed');
  expect(copy()).toContain('Stored name');
  await press('Back');
  const newID = '40000000-0000-4000-8000-000000000009';
  const rebuilt = { ...done, id: newID, exercises: done.exercises.map(exercise => ({ ...exercise, plan_day_id: newID })) };
  servedPlan = { ...servedPlan, days: [rebuilt, planned], warmup_contents: { frozen, ...warmupPlan('New name').warmup_contents } };
  await act(async () => {
    await client.invalidateQueries({ queryKey: planKeys.detail(plan.id) });
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  await select(newID);
  await press('Warm-up, 1 item, completed');
  expect(copy()).toContain('Warm-up done');
  expect(copy()).toContain('Stored name');
  await press('Back');
  await select(planned.id);
  await press('Warm-up, 1 item');
  expect(copy()).toContain('New name');
  expect(copy()).not.toContain('First name');
  expect((await readWorkoutSnapshot(studentId))?.plan.days[0].warmup?.done_at).toBe(plan.created_at);
});

test('139 legacy cache and pre-098 history keep the summary, pending set and manual warm-up action', async () => {
  const { day, next } = serveFinishDays();
  const history = { ...day, completed_at: plan.created_at, completion_source: 'manual' as const };
  const legacy = { ...plan, days: [history, next] };
  await saveWorkoutSnapshot(studentId, legacy);
  const lift = next.exercises[0];
  const pending = { id: 1, dayId: next.id, exerciseId: lift.exercise_id, stableSetId: lift.sets[0].id,
    loggedDate: gymDayToday(), status: 'pending', attempts: 1, retryAt: Date.now() + 60_000,
    request: { plan_exercise_id: lift.id, set_index: 0, weight_kg: '82.50', reps: 5, completed: false, failed: false },
    log: { id: 'local:' + lift.sets[0].id, student_id: studentId, exercise_id: lift.exercise_id, plan_day_id: next.id,
      plan_exercise_id: lift.id, set_index: 0, weight_kg: '82.50', reps: 5, completed: false, failed: false,
      logged_at: new Date().toISOString(), logged_date: gymDayToday() } };
  await AsyncStorage.setItem('training.set-sync.v1.' + studentId, JSON.stringify({ pending: [pending], confirmed: {} }));
  servedPlan = legacy;
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') throw new Error('offline');
    return original(path, options);
  });
  await mount();
  expect(copy()).toContain(t('training.allDay.summary', [t('training.allDay.today'), 1]));
  expect(renderer.root.findByProps({ testID: 'training-add-warmup' }).props.accessibilityLabel).toBe('Add warm-up set');
  expect(renderer.root.findAllByProps({ testID: 'pre-warmup-entry' })).toHaveLength(0);
  expect(accountSetSync(studentId).queue.pending()[0]).toMatchObject({ stableSetId: pending.stableSetId, request: pending.request });
  servedPlan = { ...legacy, days: [{ ...history, warmup: null }, next], warmup_contents: warmupPlan().warmup_contents };
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.detail(plan.id) }); });
  await act(async () => { renderer.root.findByType(TrainingWeekStrip).props.onSelect(day.id); });
  expect(renderer.root.findAllByProps({ testID: 'pre-warmup-entry' })).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.includes('/warmup/'))).toBe(false);
});

test.each<['light' | 'dark', Locale, string, string, string, string, string]>([
  ['light', 'zh', '热身，20 项', '，已完成', '热身完成', '热身已完成', '热身也是训练的一部分，热身做到位，\n正式组才能更好地发上力'],
  ['dark', 'zh-Hant', '熱身，20 項', '，已完成', '熱身完成', '熱身已完成', '熱身也是訓練的一部分，熱身做到位，\n正式組才能更好地發上力'],
  ['dark', 'en', 'Warm-up, 20 items', ', completed', 'Finish warm-up', 'Warm-up done', 'Warming up is part of training. Do it well and your working sets will feel stronger.'],
])('139 %s %s at 360dp and large type keeps 20 full cards scrollable above a separate dock', async (scheme, locale, label, completed, action, done, intro) => {
  setLocaleOverride(locale);
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 720, fontScale: 2, scale: 3 });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const template = '名'.repeat(60);
  const heading = '标'.repeat(40);
  const note = '慢'.repeat(120);
  const exercise = { kind: 'exercise' as const, name: '呼吸', exercise_id: 'catalog' };
  servedPlan = { ...warmupPlan(), warmup_contents: { a: { name: template, items: [
    { ...exercise, exercise_id: 'gone', name: '原名' },
    { kind: 'heading', text: heading }, ...Array.from({ length: 18 }, () => exercise),
    { ...exercise, volume: '8 次', note },
  ] } } };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/exercises') return { exercises: [{ id: 'catalog', name: '呼吸', name_en: 'Breathing' }] } as never;
    if (path === warmupPath) return { warmup: { keys: ['a'], done_at: plan.created_at }, warmup_contents: servedPlan.warmup_contents } as never;
    return original(path, options);
  });
  await act(async () => {
    renderer = create(<QueryClientProvider client={client}><ColorSchemeProvider scheme={scheme}><TodayWorkoutView /></ColorSchemeProvider></QueryClientProvider>);
  });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)); });
  expect(control('pre-warmup-entry').props.accessibilityRole).toBe('button');
  await press(label);
  const page = warmupModal()!;
  expect(page.props.animationType).toBe('none');
  const scroll = page.findByType(ScrollView);
  expect(scroll.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  expect(page.findByType(FinishWorkoutButton).props.label).toBe(action);
  expect(copy()).toEqual(expect.arrayContaining([intro, template, heading, '原名', '8 次 · ' + note]));
  expect(scroll.findAllByType(Text).every(node => node.props.numberOfLines == null)).toBe(true);
  const cards = scroll.findAllByType(View).filter(node => node.props.accessible && node.props.accessibilityLabel);
  expect(cards).toHaveLength(20);
  expect(cards[19].props.accessibilityLabel).toBe((locale === 'en' ? '20, Breathing, ' : '20，呼吸，') + '8 次 · ' + note);
  expect(cards[19].props.onPress).toBeUndefined();
  expect(StyleSheet.flatten(cards[19].props.style).backgroundColor).toBe(resolveColors(scheme).surfaceCard);
  await press(action);
  await press(label + completed);
  expect(copy()).toContain(done);
  expect(warmupModal()!.findAllByType(FinishWorkoutButton)).toHaveLength(0);
});

test('139 a rest placeholder with no exercises keeps the original header', async () => {
  servedPlan = warmupPlan();
  servedPlan.days[0].exercises = [];
  await mount();
  expect(renderer.root.findAllByProps({ testID: 'pre-warmup-entry' })).toHaveLength(0);
  expect(copy()).toContain(t('training.allDay.summary', [t('training.allDay.today'), 0]));
});

test('139 foreground retries a transient first read of pending warmups', async () => {
  servedPlan = warmupPlan();
  const key = 'training.pre-warmup.v1.' + studentId;
  await AsyncStorage.setItem(key, JSON.stringify([servedPlan.days[0]]));
  const read = jest.mocked(AsyncStorage.getItem).getMockImplementation()!;
  let failed = false;
  jest.mocked(AsyncStorage.getItem).mockImplementation(async name => {
    if (name === key && !failed) { failed = true; throw new Error('storage busy'); }
    return read(name);
  });
  const listeners = jest.spyOn(AppState, 'addEventListener');
  failCompletion = true;
  try {
    await mount();
    expect(failed).toBe(true);
    await act(async () => { listeners.mock.calls.filter(([event]) => event === 'change').forEach(([, fn]) => fn('active')); });
    expect(control('pre-warmup-entry').props.accessibilityLabel).toBe('Warm-up, 1 item, completed');
    expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === warmupPath)).toBe(true);
  } finally { jest.mocked(AsyncStorage.getItem).mockImplementation(read); }
});

test('P39 switching modes during the swipe hint delay suppresses TalkBack and keeps the hint eligible', async () => {
  const mode = jest.spyOn(visibility, 'isSelfVisible').mockReturnValue(false);
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {}).mockClear();
  await mount();
  await expandFirst();
  await press('Add warm-up set');
  mode.mockReturnValue(true);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 340)); });
  expect(announce).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem(`training.added-set-swipe-hint.${studentId}`)).toBeNull();
});

test('141 picker blocks planned and added exercises and opens the first of three in selection order', async () => {
  await mount();
  const body = () => renderer.root.findByType(AllDayBody).props;
  const picker = () => renderer.root.findByType(ExercisePicker).props;
  await act(async () => body().onAddExercise());
  expect(picker().blocked[plan.days[0].exercises[0].exercise_id].message).toBe(t('student.added.inPlan'));
  const ids = [9, 7, 8].map(n => '60000000-0000-4000-8000-00000000000' + n);
  await act(async () => picker().onConfirm(ids));
  const added = body().sheet.exercises.slice(-3);
  expect(added.map((block: { exercise: { exercise_id: string } }) => block.exercise.exercise_id)).toEqual(ids);
  expect(added.map((block: { collapsed: boolean }) => block.collapsed)).toEqual([false, true, true]);
  await act(async () => body().onAddExercise());
  expect(picker().blocked[ids[1]].subtitle).toBe(t('student.added.alreadyAdded'));
  await act(async () => picker().onClose());
  expect(body().sheet.exercises.slice(-3)).toEqual(added);
});

test('141 round buttons keep warmup, set and exercise actions on editable days', async () => {
  await mount();
  for (const [key, height] of [['warmup', 40], ['set', 40], ['exercise', 50]]) {
    expect(StyleSheet.flatten(renderer.root.findByProps({ testID: 'training-add-' + key }).props.style)).toMatchObject({
      minHeight: height, borderColor: resolveColors('light').gold500, backgroundColor: resolveColors('light').surfaceCard,
    });
  }
});

test('141 missing exercise feedback prefills only the search text and keeps the picker open', async () => {
  await mount();
  await act(async () => renderer.root.findByType(AllDayBody).props.onAddExercise());
  await act(async () => renderer.root.findByType(ExercisePicker).props.onFeedback('curl $&'));
  expect(renderer.root.findByProps({ accessibilityLabel: t('compliance.description') }).props.value).toBe(t('feedback.missing', ['curl $&']));
  expect(renderer.root.findAllByProps({ label: t('compliance.usage'), selected: true })).toHaveLength(0);
  expect(renderer.root.findAllByProps({ label: t('self.feedback.catalog'), selected: true }).length).toBeGreaterThan(0);
  expect(renderer.root.findByType(ExercisePicker)).toBeDefined();
});

function formalVideoFixture() {
  const exercise = plan.days[0].exercises[0];
  servedPlan = { ...plan, trainee_id: studentId };
  const log = { id: '90000000-0000-4000-8000-000000000000', student_id: studentId, plan_exercise_id: exercise.id,
    exercise_id: exercise.exercise_id, set_index: 0, weight_kg: '80', reps: 5, rpe: '8', completed: true,
    failed: false, assumed: false, adhoc: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' };
  return { exercise, log };
}

test('145 VBT off: formal badges keep set indexes after deleting the middle extra set', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const { log } = formalVideoFixture();
  const logs = [log, { ...log, id: 'extra', set_index: 2 }];
  let refreshed = false;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) =>
    path.includes('/sets?') ? { logs: refreshed ? logs : [log] } as never : original(path, options));
  await act(async () => {
    renderer = create(<SafeAreaInsetsContext.Provider value={{ top: 22, bottom: 24, left: 0, right: 0 }}>
      <QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>
    </SafeAreaInsetsContext.Provider>);
  });
  await waitForWorkout(() => renderer.root.findAllByType(AllDayBody).length > 0 && sheetRows()[0]?.sourceLog?.id === log.id);
  refreshed = true;
  await act(async () => { await client.invalidateQueries({ queryKey: ['set-logs'] }); });
  await waitForWorkout(() => logs.every((item, index) => sheetRows()[index]?.sourceLog?.id === item.id));
  await expandFirst();
  await waitForWorkout(() => renderer.root.findAllByType(VideoAttachmentControls).length === 2);
  const working = renderer.root.findAllByType(VideoAttachmentControls);
  expect(working.map(item => item.props.badge.setOrdinal)).toEqual([1, 3]);
  await act(async () => useVideoUploadStore.setState({ records: {
    [studentId + ':' + working[1].props.stableSetId]: { ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: 'extra' },
  } }));
  await act(async () => working[1].props.onReplay());
  const replay = renderer.root.findAllByType(VideoAttachmentControls).find(node => node.props.canWriteReplay)!;
  expect(replay.props.badge.setOrdinal).toBe(3);
});

test('145 VBT off: syncing a warm-up refreshes a remotely deleted formal video', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const { exercise, log } = formalVideoFixture();
  let deleted = false;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('/sets?')) return { logs: [log] } as never;
    if (path.endsWith('/videos')) return { videos: deleted ? [] : [
      { id: 'remote', set_log_id: log.id, size_bytes: 100, created_at: log.logged_at },
    ] } as never;
    if (path === '/sets/log') return { id: '90000000-0000-4000-8000-000000000001', logged_at: log.logged_at } as never;
    return original(path, options);
  });
  await renderWorkout();
  const key = studentId + ':' + exercise.sets[0].id;
  const video = () => useVideoUploadStore.getState().records[key];
  await waitForWorkout(() => video()?.status === 'uploaded');
  expect(video().attachmentId).toBe('remote');
  deleted = true;
  const queue = accountSetSync(studentId).queue;
  await act(async () => {
    await queue.enqueue({ stableSetId: 'warm', dayId: exercise.plan_day_id, exerciseId: exercise.exercise_id,
      loggedDate: log.logged_date, request: { plan_exercise_id: exercise.id, set_index: 1,
        weight_kg: '20', reps: 5, is_warmup: true, completed: true, logged_date: log.logged_date } });
  });
  await waitForWorkout(() => sheetRows().some(row => row.sourceLog?.id === '90000000-0000-4000-8000-000000000001'));
  expect(video()?.status ?? 'none').toBe('none');
});

async function openFailureExercise(last = false) {
  AppState.currentState = 'active';
  const { first, second } = serveTwoExercises();
  const set = first.sets[0];
  if (last) servedPlan.days[0].exercises = [first];
  servedPlan.days[0].exercises[0] = { ...first, sets: [
    { ...set, set_type: 'failed', target_reps: 1, load_mode: 'bodyweight', target_value: null, intensity_mode: null },
  ] };
  await renderWorkout();
  await waitForWorkout(() => renderer.root.findAllByProps({ testID: 'all-day-result-' + set.id }).length > 0);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  return { first, second, circle: 'all-day-result-' + set.id, reps: 'all-day-edit-reps-' + set.id };
}

test('150 a blank circle saves zero and waits for the automatic keypad before advancing and showing rest', async () => {
  const { first, second, circle, reps } = await openFailureExercise();
  expect(control(reps).props.accessibilityLabel).toContain('Failure');
  jest.useFakeTimers();
  await pressControl(circle);
  expect(renderer.root.findByType(NumberPad).props).toMatchObject({ field: 'reps', initialValue: '' });
  expect(sheetRows()[0].sourceLog).toMatchObject({ completed: true, reps: 0 });
  await elapse(1000);
  expect(openBlocks()).toEqual([first.id]);
  expect(ring()).toBeUndefined();
  await pressPad(t('training.allDay.done'));
  expect(sheetRows()[0].status).toBe('complete');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
  expect(openBlocks()).toEqual([second.id]);
  expect(ring()).toBeDefined();
});

test('150 edit in place, erase, mark failed and clear without cycling on Done', async () => {
  const { first, circle, reps } = await openFailureExercise();
  await pressControl(circle);
  await pressPad('Hide keyboard');
  await pressControl(reps);
  await pressPad('1');
  await pressPad('2');
  await pressPad(t('training.allDay.done'));
  expect(sheetRows()[0].sourceLog).toMatchObject({ completed: true, reps: 12, set_index: 0, plan_exercise_id: first.id });
  await pressControl(reps);
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad(t('designSystem.numberPad.backspace'));
  expect(sheetRows()[0].sourceLog?.reps).toBe(0);
  await pressControl(circle);
  expect(sheetRows()[0].status).toBe('failed');
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  await pressControl(circle);
  expect(sheetRows()[0].status).toBe('pending');
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

test.each(['check', 'filled', 'done'])('150 no automatic keypad for %s', async action => {
  const { first, circle, reps } = await openFailureExercise();
  if (action === 'check') await pressControl('all-day-check-' + first.id);
  else {
    await pressControl(reps);
    if (action === 'done') await pressPad(t('training.allDay.done'));
    else {
      await pressPad('8');
      await pressControl(circle);
    }
  }
  expect(sheetRows()[0].sourceLog).toMatchObject({ completed: true, reps: action === 'filled' ? 8 : 0 });
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

test('150 the final automatic keypad keeps digits through lock and waits until Done', async () => {
  const listeners = jest.spyOn(AppState, 'addEventListener');
  const { circle } = await openFailureExercise(true);
  await pressControl(circle);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await pressPad('1');
  await pressPad('2');
  for (const state of ['background', 'active'] as const) {
    await act(async () => { listeners.mock.calls.filter(([event]) => event === 'change').forEach(([, fn]) => fn(state)); });
  }
  expect(renderer.root.findByType(NumberPad).props.initialValue).toBe('12');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await pressPad(t('training.allDay.done'));
  await waitForWorkout(() => renderer.root.findAllByType(WorkoutCompletionFlowView).length > 0);
  expect(sheetRows()[0].sourceLog?.reps).toBe(12);
});

test('150 an added bodyweight failure set checks off empty and resumes the advance', async () => {
  const { circle, second } = await openFailureExercise();
  await press('＋ Add set');
  await pressPad('Hide keyboard');
  const extra = sheetRows().find(row => row.kind === 'extra')!;
  jest.useFakeTimers();
  await pressControl('all-day-result-' + extra.stableSetId);
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  await pressPad('Hide keyboard');
  await pressControl(circle);
  await elapse(1000);
  await pressPad('Hide keyboard');
  expect(sheetRows().find(row => row.kind === 'extra')?.sourceLog).toMatchObject({ reps: 0, completed: true });
  expect(openBlocks()).toEqual([second.id]);
});

test('the combined demo opens the failure and video updates above an untouched day', async () => {
  const flags = ['EXPO_PUBLIC_DEMO_MODE', 'EXPO_PUBLIC_DEMO_FAILURE_REPS', 'EXPO_PUBLIC_DEMO_UPDATE_NOTES'];
  const previous = flags.map(name => process.env[name]);
  try {
    flags.forEach(name => { process.env[name] = '1'; });
    AppState.currentState = 'active';
    resetLaunchForLogin();
    const seed = buildDemoSeed(gymDayToday());
    resetDemoBackend();
    useSessionStore.setState({ user: seed.user });
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      const response = await demoResponse(path, options);
      const body = JSON.parse(await response.text());
      return (options?.schema ? options.schema.parse(body) : body) as never;
    });
    await act(async () => {
      renderer = create(<SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: 0 }}>
        <QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>
      </SafeAreaInsetsContext.Provider>);
    });
    await waitForWorkout(() => renderer.root.findAllByType(AllDayBody).length > 0 && sheetRows().length === 3);
    expect(sheetRows().every(row => row.status === 'pending')).toBe(true);
    await waitForWorkout(() => renderer.root.findAllByType(UpdateNotesDialog).length > 0);
    const dialog = renderer.root.findByType(UpdateNotesDialog);
    expect(dialog.props.pages).toMatchObject([{ demo: 'failureReps', version: 2 }, { demo: 'video', version: 2 }]);
    await act(async () => dialog.props.finish());
    expect(renderer.root.findAllByType(UpdateNotesDialog)).toHaveLength(0);
  } finally {
    flags.forEach((name, i) => {
      if (previous[i] == null) delete process.env[name];
      else process.env[name] = previous[i];
    });
    resetDemoBackend();
    resetLaunchForLogin();
  }
});

test('150 an offline blank survives workout and queue recreation then sends once', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  const original = network.getMockImplementation();
  const connect = (online: boolean) => act(async () => {
    network.mock.calls.forEach(([listener]) => listener({
      type: online ? 'wifi' : 'none', isConnected: online, isInternetReachable: online, details: null,
    } as Parameters<typeof listener>[0]));
  });
  try {
    const { circle } = await openFailureExercise();
    await connect(false);
    await pressControl(circle);
    await pressPad('Hide keyboard');
    expect(logBodies()).toEqual([]);
    await act(async () => renderer.unmount());
    client.clear();
    const user = useSessionStore.getState().user;
    useSessionStore.setState({ user: null });
    useSessionStore.setState({ user });
    network.mockClear().mockImplementation(listener => {
      listener({ type: 'none', isConnected: false, isInternetReachable: false, details: null } as Parameters<typeof listener>[0]);
      return () => {};
    });
    await renderWorkout();
    await waitForWorkout(() => !!renderer.root.findAllByType(AllDayBody).length && sheetRows()[0]?.status === 'complete');
    expect(sheetRows()[0].repsText).toBe('');
    expect(logBodies()).toEqual([]);
    await connect(true);
    await waitForWorkout(() => !accountSetSync(studentId).queue.pending().length);
    expect(logBodies()).toMatchObject([{ reps: 0, completed: true }]);
  } finally {
    if (original) network.mockImplementation(original);
    else network.mockReset();
  }
});

test('150 finishing the day fills untouched failure sets with zero without a keypad', async () => {
  const { first } = await openFailureExercise();
  await pressControl('finish-workout');
  if (renderer.root.findAllByProps({ testID: 'finish-confirmation' }).length) await press(t('training.finish.confirm'));
  const completion = () => jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path.endsWith('/complete'));
  await waitForWorkout(() => !!completion());
  expect(completion()?.[1]?.body).toMatchObject({ fill_remaining: true, fill: [
    { plan_exercise_id: first.id, set_index: 0, reps: 0 },
  ] });
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

test('150 first video creates the same zero-rep log without opening a keypad', async () => {
  await openFailureExercise();
  const camera = renderer.root.findAllByType(VideoAttachmentControls)[0];
  expect(camera.props.badge).toMatchObject({ missingFailureReps: true, reps: null });
  expect(camera.props.buildLogRequest()).toMatchObject({ reps: 0, completed: true });
  await act(async () => { await camera.props.ensureSetLog(); });
  expect(logBodies()).toMatchObject([{ reps: 0, completed: true }]);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(0);
});

const failureBench = { set_type: 'failed', target_reps: 1, load_mode: 'fixed_weight', target_weight: '80', intensity_mode: 'weight', target_value: '80' } as const;
const failureCompletions = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'));

test.each(['switch', 'restart', 'blur', 'clear'])('150 last circle persists before keypad dismissal and completes exactly once even if cleared (%s)', async action => {
  serveBench([failureBench]);
  anotherBenchDay();
  await mount();
  await expandFirst();
  const day = plan.days[0].id;
  const cleanups: (() => void)[] = [];
  if (action === 'blur') await act(async () => {
    for (const [focus] of [...jest.mocked(useFocusEffect).mock.calls]) {
      const cleanup = focus();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
    }
  });
  const network = jest.mocked(NetInfo.addEventListener);
  const connect = async (online: boolean) => act(async () => {
    network.mock.calls.at(-1)![0]({ isConnected: online, isInternetReachable: online } as Parameters<Parameters<typeof NetInfo.addEventListener>[0]>[0]);
  });
  await connect(false);
  await benchResult(0);
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  const persisted = async () => JSON.parse(await AsyncStorage.getItem('training.completion-gate.v1.' + studentId) ?? '{}')[day];
  expect(await persisted()).toBeDefined();
  if (action === 'clear') {
    await benchResult(0);
    await benchResult(0);
    expect(await persisted()).toBeDefined();
    expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
    expect(sheetRows()[0].status).toBe('pending');
  } else if (action === 'blur') {
    await act(async () => { cleanups.forEach(blur => blur()); });
  } else if (action === 'restart') {
    act(() => renderer.unmount());
    client.clear();
    accountSetSync(studentId).stop();
    await mount();
  } else {
    await selectBenchDay('next-day');
    expect(sheetRows()[0].stableSetId).toBe('next-set');
  }
  await connect(true);
  await waitForWorkout(() => !accountSetSync(studentId).queue.pending().length);
  await waitForWorkout(() => failureCompletions().length > 0);
  expect(failureCompletions().map(([path]) => path)).toEqual([expect.stringContaining(day)]);
});

function delayFirstSetWrite() {
  const queue = accountSetSync(studentId).queue;
  const enqueue = queue.enqueue.bind(queue);
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  jest.spyOn(queue, 'enqueue').mockImplementationOnce(async input => { await wait; return enqueue(input); });
  return release;
}

test('150 queued reps follow the original set across a day change during the first save', async () => {
  serveBench([failureBench, {}]);
  anotherBenchDay();
  await mount();
  await expandFirst();
  const release = delayFirstSetWrite();
  await benchResult(0);
  await pressPad('1');
  await pressPad('2');
  await selectBenchDay('next-day');
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 50)); });
  expect(sheetRows()[0].stableSetId).toBe('next-set');
  expect(logBodies().at(-1)).toMatchObject({ plan_exercise_id: plan.days[0].exercises[0].id, set_index: 0, reps: 12, completed: true });
});

test('150 background preserves the advance while the automatic keypad is open', async () => {
  const listeners = jest.spyOn(AppState, 'addEventListener');
  const { circle, second } = await openFailureExercise();
  await press('＋ Add set');
  await pressPad('Hide keyboard');
  jest.useFakeTimers();
  await pressControl(circle);
  for (const state of ['background', 'active'] as const) {
    await act(async () => { listeners.mock.calls.filter(([event]) => event === 'change').forEach(([, fn]) => fn(state)); });
  }
  await elapse(1000);
  await pressPad('Hide keyboard');
  expect(openBlocks()).toEqual([second.id]);
  expect(logBodies()).toHaveLength(1);
});

test('150 final circle stops the previous timer while the keypad stays open', async () => {
  installRestClock();
  const [first, last] = await mountRestSets('main_lift', [10, failureBench]);
  const sound = jest.spyOn(restNotifications, 'playRestCompletionSound');
  await first();
  expectRest('0:10');
  await last();
  act(() => jest.advanceTimersByTime(11000));
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  expect(sound).not.toHaveBeenCalled();
});

test('150 nonfinal rest runs from the tap during slow storage', async () => {
  installRestClock();
  const [first] = await mountRestSets('main_lift', [{ ...failureBench, rest_seconds: 60 }, 90]);
  const release = delayFirstSetWrite();
  await first();
  act(() => jest.advanceTimersByTime(5000));
  expect(logBodies()).toEqual([]);
  await act(async () => release());
  await pressPad('Hide keyboard');
  expectRest('0:55');
});

const benchPoints = async () => (await trainingE1RMRepository.historySnapshot(studentId)).points;
const benchPRs = async () => JSON.parse((await AsyncStorage.getItem(trainingConstants.STORAGE_KEYS.e1rm))!).prs;

test('150 failure bench records only settled reps and clears the estimate when emptied', async () => {
  serveBench([failureBench, {}]);
  await mount();
  await expandFirst();
  await benchResult(0);
  expect(await benchPoints()).toEqual([]);
  await pressPad('2');
  await press('Reps 2, Failure');
  expect(await benchPoints()).toEqual([]);
  expect(await benchPRs()).toEqual([]);
  await pressPad('0');
  await pressPad('Hide keyboard');
  expect(await benchPoints()).toEqual([]);
  expect(await benchPRs()).toEqual([]);
  await pressControl('all-day-edit-reps-bench-0');
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad(t('training.allDay.done'));
  expect(await benchPoints()).toMatchObject([{ sourceReps: 2 }]);
  expect(await benchPRs()).toHaveLength(1);
  await pressControl('all-day-edit-reps-bench-0');
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad('Hide keyboard');
  expect(await benchPoints()).toEqual([]);
  expect(await benchPRs()).toEqual([]);
});

test.each([false, true])('150 erasing synced reps offline clears the estimate kept under the server ID (closing in between=%s)', async reopen => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  serveBench([failureBench, {}]);
  await mount();
  await expandFirst();
  await benchResult(0);
  await pressPad('1');
  await pressPad('0');
  await pressPad('Hide keyboard');
  await waitForWorkout(() => !accountSetSync(studentId).queue.pending().length);
  const serverId = '90000000-0000-4000-8000-000000000000';
  expect(await benchPoints()).toMatchObject([{ setLogId: serverId, sourceReps: 10 }]);
  serveBenchLogs([{ id: serverId, set_index: 0, reps: 10, completed: true, logged_at: new Date(Date.now() + 1000).toISOString() }]);
  await act(async () => { await client.invalidateQueries({ queryKey: ['set-logs'] }); await new Promise(resolve => setTimeout(resolve, 60)); });
  expect(accountSetSync(studentId).queue.snapshot().confirmed).toEqual({});
  await act(async () => network.mock.calls.forEach(([fn]) =>
    fn({ isConnected: false, isInternetReachable: false } as Parameters<typeof fn>[0])));
  await pressControl('all-day-edit-reps-bench-0');
  await pressPad(t('designSystem.numberPad.backspace'));
  if (reopen) {
    await pressPad(t('designSystem.numberPad.backspace'));
    await pressPad('8');
    await pressPad('Hide keyboard');
    await pressControl('all-day-edit-reps-bench-0');
  }
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad('Hide keyboard');
  expect(await benchPoints()).toEqual([]);
  expect(await benchPRs()).toEqual([]);
});

test('150 changing an earlier failure bench from five to six keeps both PRs', async () => {
  serveBench(['100', '105', '110'].map(weight => ({
    ...failureBench, target_weight: weight, target_value: weight, target_rpe: null,
  })));
  await mount();
  await expandFirst();
  for (const i of [0, 1]) {
    await benchResult(i);
    await pressPad('5');
    await pressPad('Hide keyboard');
  }
  const prs = await benchPRs();
  expect(prs).toHaveLength(2);
  await pressControl('all-day-edit-reps-bench-0');
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad('6');
  await pressPad('Hide keyboard');
  expect(await benchPRs()).toEqual(prs);
  expect(await benchPoints()).toEqual(expect.arrayContaining([expect.objectContaining({ sourceWeightKg: 100, sourceReps: 6 })]));
});

test('150 warmup copied from an empty failure set waits for both weight and reps', async () => {
  await openFailureExercise();
  await press('Add warm-up set');
  await pressPad('2');
  await pressPad('0');
  await pressPad('Hide keyboard');
  expect(sheetRows()[0]).toMatchObject({ kind: 'warmup', weightText: '20', repsText: '', status: 'pending' });
  expect(logBodies()).toEqual([]);
  await pressControl('all-day-edit-reps-' + sheetRows()[0].stableSetId);
  await pressPad('5');
  expect(logBodies()).toMatchObject([{ is_warmup: true, weight_kg: '20', reps: 5 }]);
});

test('150 collapsed mixed segments align the load column', async () => {
  serveBench([failureBench, {}]);
  await mount();
  await expandFirst();
  const id = sheetRows()[0].exercise.id;
  await pressControl('all-day-exercise-' + id);
  const column = (i: number) => {
    const line = renderer.root.findAllByType(View).find(node => node.props.testID === 'all-day-summary-' + id + '-' + i)!;
    const style = StyleSheet.flatten(line.props.children[0].props.style);
    return [style.width, style.minWidth, style.flexBasis, style.flexGrow];
  };
  expect(column(0)).toEqual(column(1));
});

test('150 restored extra draft inherits the current last prescription without a legacy single', async () => {
  serveBench([failureBench]);
  const exercise = servedPlan.days[0].exercises[0];
  const stableSetId = 'extra:' + exercise.id + ':1';
  const queue = accountSetSync(studentId).queue;
  await queue.ready;
  await queue.saveDraft({ stableSetId, exercise, kind: 'extra', planSet: { ...exercise.sets[0], id: stableSetId, set_type: 'working' },
    exerciseOrdinal: 0, setIndex: 1, sourceLog: null, weightText: '', repsText: '1', rpeText: '', status: 'pending' });
  await mount();
  await expandFirst();
  expect(sheetRows()[1]).toMatchObject({ repsText: '', planSet: { set_type: 'failed' } });
  expect(control('all-day-result-' + stableSetId)).toBeDefined();
});

test('150 failure weight and RPE keys retain normal key height', async () => {
  serveBench([failureBench]);
  await mount();
  await expandFirst();
  for (const field of ['weight', 'effort']) {
    if (field === 'weight') await press('Edit set 1');
    else await pressControl('all-day-edit-effort-bench-0');
    const key = renderer.root.findByType(NumberPad).findAllByType(FeedbackPressable).find(n => n.props.accessibilityLabel === '1')!;
    expect(StyleSheet.flatten(key.props.style).height).toBe(52);
    await pressPad('Hide keyboard');
  }
});

test('150 demo taps stay centered inside the 1, 2 and Done keys', async () => {
  await act(async () => { renderer = create(<FailureRepsDemo active={false} />); });
  for (const label of [1, 2, '✓ ' + t('training.allDay.done')]) {
    const key = renderer.root.findAllByType(View).find(view => view.props.style?.height === 48 &&
      view.findAllByType(Text).some(node => node.props.children === label))!;
    expect(key.props.style).toMatchObject({ alignItems: 'center', justifyContent: 'center' });
    expect(key.findAll(node => StyleSheet.flatten(node.props.style)?.width === 34).length).toBeGreaterThan(0);
  }
});

test.each([false, true])('150 online last circle syncs before Done and does not submit twice, clear=%s', async clear => {
  const { circle } = await openFailureExercise(true);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await pressControl(circle);
  await waitForWorkout(() => failureCompletions().length > 0);
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  if (clear) {
    await pressControl(circle);
    await pressControl(circle);
    expect(sheetRows()[0].status).toBe('pending');
    expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  } else {
    await pressPad('1');
    await pressPad('2');
    await pressPad('Hide keyboard');
    await waitForWorkout(() => renderer.root.findAllByType(WorkoutCompletionFlowView).length === 1);
  }
  expect(failureCompletions().map(([, options]) => options?.method)).toEqual(['POST']);
});

test('150 Done checks off an added set to failure without reps', async () => {
  serveBench([{}, failureBench]);
  await mount();
  await expandFirst();
  await press('＋ Add set');
  await pressPad(t('training.allDay.done'));
  expect(logBodies()).toEqual([expect.objectContaining({ set_index: 2, reps: 0, completed: true })]);
});

test('150 an extra with only the inherited bench weight stays empty when hidden and on exercise check', async () => {
  serveBench([{}, failureBench]);
  await mount();
  await expandFirst();
  await press('＋ Add set');
  await pressPad('Hide keyboard');
  expect(logBodies()).toEqual([]);
  const extra = sheetRows().find(row => row.kind === 'extra')!;
  await pressControl('all-day-edit-reps-' + extra.stableSetId);
  await pressPad('2');
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ reps: 0, completed: false });
  const id = sheetRows()[0].exercise.id;
  await pressControl('all-day-exercise-' + id);
  expect(control('all-day-exercise-' + id).props.accessibilityLabel).not.toContain('2×Failure');
  await pressControl('all-day-check-' + id);
  expect(logBodies().map(log => log.set_index)).toEqual([2, 2, 0, 1]);
});

test('150 a weighted historical zero-rep warmup is never deleted on finish', async () => {
  serveBench([failureBench]);
  serveBenchLogs([{ set_index: 1, is_warmup: true, weight_kg: '40', reps: 0 }]);
  await mount();
  const remove = jest.spyOn(accountSetSync(studentId).queue, 'remove');
  await tapFinish();
  expect(remove).not.toHaveBeenCalled();
  expect(logBodies().some(log => log.is_warmup)).toBe(false);
});

test('150 a rejected automatic finish cannot reward the student after dismissal', async () => {
  const { circle } = await openFailureExercise(true);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete')) throw new ApiError('backend', 'Rejected', { status: 422 });
    return original(path, options);
  });
  await pressControl(circle);
  await pressPad('Hide keyboard');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 550)); });
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
});

test('150 a queued clear after a day switch keeps the original automatic completion', async () => {
  serveBench([failureBench]);
  const nextDayId = '40000000-0000-4000-8000-000000000001';
  const nextBenchId = '50000000-0000-4000-8000-000000000001';
  anotherBenchDay(nextDayId, nextBenchId);
  await mount();
  await expandFirst();
  const release = delayFirstSetWrite();
  await benchResult(0);
  await benchResult(0);
  await benchResult(0);
  await selectBenchDay(nextDayId);
  await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 80)); });
  expect(sheetRows()[0].stableSetId).toBe('next-set');
  expect(logBodies().at(-1)).toMatchObject({ completed: false, failed: false });
  expect(failureCompletions().map(([, options]) => options?.method)).toEqual(['POST']);
  await expandExercise(nextBenchId);
  await pressControl('all-day-result-next-set');
  expect(logBodies().at(-1)).toMatchObject({ plan_exercise_id: nextBenchId, completed: true });
  expect(sheetRows()[0].status).toBe('complete');
  await waitForWorkout(() => failureCompletions().length === 2);
  expect(failureCompletions()[1][0]).toContain(nextDayId);
});

test('150 clearing and rechecking offline after delivery keeps the day finished', async () => {
  const network = jest.mocked(NetInfo.addEventListener).mockClear();
  const { circle } = await openFailureExercise(true);
  await pressControl(circle);
  await waitForWorkout(() => failureCompletions().length === 1);
  const connect = (online: boolean) => act(async () => {
    network.mock.calls.forEach(([fn]) => fn({ isConnected: online, isInternetReachable: online } as Parameters<typeof fn>[0]));
  });
  await connect(false);
  await pressControl(circle);
  await pressControl(circle);
  expect(sheetRows()[0].status).toBe('pending');
  await pressControl(circle);
  await pressPad('Hide keyboard');
  await connect(true);
  await waitForWorkout(() => !accountSetSync(studentId).queue.pending().length);
  expect(logBodies().at(-1)).toMatchObject({ completed: true, failed: false });
  expect(failureCompletions().map(([, options]) => options?.method)).toEqual(['POST']);
});

test.each([false, true])('150 clearing a typed extra overwrites its log even before delivery (offline=%s)', async offline => {
  const { first } = await openFailureExercise();
  if (offline) await act(async () => {
    const listener = jest.mocked(NetInfo.addEventListener).mock.calls.at(-1)![0];
    listener({ isConnected: false, isInternetReachable: false } as Parameters<typeof listener>[0]);
  });
  await press('＋ Add set');
  await pressPad('Hide keyboard');
  const extra = () => sheetRows().find(row => row.kind === 'extra')!;
  await pressControl('all-day-edit-reps-' + extra().stableSetId);
  await pressPad('2');
  expect(extra().sourceLog).toMatchObject({ reps: 2, completed: false });
  await pressPad(t('designSystem.numberPad.backspace'));
  await pressPad('Hide keyboard');
  expect(extra().sourceLog).toMatchObject({ reps: 0, completed: false, failed: false });
  await pressControl('all-day-exercise-' + first.id);
  await pressControl('all-day-check-' + first.id);
  const requests = offline ? accountSetSync(studentId).queue.pending().map(entry => entry.request) : logBodies();
  expect(requests.filter(row => row?.set_index === 1)).toMatchObject([
    { reps: 2, completed: false }, { reps: 0, completed: false },
  ]);
});

test('150 a recorded zero-rep warmup still saves weight and effort edits', async () => {
  serveBench([failureBench]);
  serveBenchLogs([{ set_index: 1, is_warmup: true, weight_kg: '40', reps: 0 }]);
  await mount();
  await expandFirst();
  await press('Warm-up set 1');
  await pressPad('4');
  await pressPad('5');
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ is_warmup: true, weight_kg: '45', reps: 0 });
  await pressControl('all-day-edit-effort-' + sheetRows()[0].stableSetId);
  await pressPad('9');
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ is_warmup: true, weight_kg: '45', reps: 0, rpe: '9' });
});

test('150 a local extra follows the last prescription after an in-session refresh', async () => {
  serveBench([{ target_reps: 1 }]);
  await mount();
  await expandFirst();
  await press('＋ Add set');
  await pressPad('Hide keyboard');
  const extra = () => sheetRows().find(row => row.kind === 'extra')!;
  expect(extra().repsText).toBe('1');
  const day = servedPlan.days[0];
  const exercise = day.exercises[0];
  const updated = { ...exercise, sets: [{ ...exercise.sets[0], ...failureBench }] };
  servedPlan = { ...servedPlan, days: [{ ...day, exercises: [updated] }] };
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.detail(plan.id) }); });
  await waitForWorkout(() => sheetRows()[0].planSet.set_type === 'failed');
  expect(extra()).toMatchObject({ planSet: { set_type: 'failed' }, repsText: '' });
  await pressControl('all-day-result-' + extra().stableSetId);
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
});

test('150 editing effort preserves a legacy failure single until reps are explicitly cleared', async () => {
  serveBench([failureBench, {}]);
  serveBenchLogs([{ reps: 1 }]);
  await mount();
  await expandFirst();
  expect(sheetRows()[0].repsText).toBe('');
  await pressControl('all-day-edit-effort-bench-0');
  await pressPad('9');
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ reps: 1, rpe: '9' });
  await pressControl('all-day-edit-reps-bench-0');
  await pressPad('0');
  await pressPad('Hide keyboard');
  expect(logBodies().at(-1)).toMatchObject({ reps: 0 });
});
