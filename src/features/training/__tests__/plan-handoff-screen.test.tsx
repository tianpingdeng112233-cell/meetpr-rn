import { beforeEach, afterEach, test, expect, jest } from '@jest/globals';
import { useReminderPreference } from '@/features/settings/storage';
import { useHistoryViewModel } from '@/features/history/use-history';
import { useStudentPlanNotice } from '@/features/chat/open-coach-chat';
import { loadTodaySetRefCandidates } from '@/features/chat/SetRefSharePicker';
import { ChatExerciseNoteCard, exerciseNoteTitle } from '@/features/chat/ChatExerciseNoteCard';
import { fetchPendingVideos } from '@/features/coach/receiving/receiving-api';
import { loadRosterRows } from '@/features/coach/roster/load-roster';
import { useStudentDetail } from '@/features/coach/student-detail/use-student-detail';
import { accountSetSync, ensureVideoSet } from '../set-sync/runtime';
import { saveWorkoutSnapshot, readWorkoutSnapshot } from '../set-sync/workout-snapshot';
import { EMPTY_VIDEO_UPLOAD } from '../video-upload/model';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@/api/client';
import { authenticatedRequest, useSessionStore } from '@/api/session';
import { useStudentTabsStore } from '@/features/student-tabs';
import { WorkoutCompletionFlowView } from '../CompletionControls';
import { WeekDateSession, weekDatesFor } from '../week-dates';
import { ColorSchemeProvider } from '@/design/theme';
import { DeferMotionPreference } from '@/design/useReducedMotion';
import { PlanNoticeDialog } from '../PlanNoticeDialog';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { coachAlert } from '@/navigation/student-visibility';
import { bindKeys } from '@/api/domains/bind';
import { VideoPlayback } from '../video-upload/VideoPlayback';
import { AllDayBody } from '../AllDayBody';
import { trainingWeekStrip } from '@/domain/plan/week-strip';
import { TrainingDateCalendar } from '../TrainingDateCalendar';
import { TrainingWeekStrip } from '../TrainingWeekStrip';
import { resumePlanNotices } from '../use-plan-notice';
import { RestTimer, type RestTimerHandle } from '../RestTimer';
import { TodayWorkoutView } from '../TodayWorkoutView';
import { planKeys, plansRepository, type PlanDetail } from '@/api/domains/plans';
import { setLocaleOverride, t } from '@/i18n';
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { AccessibilityInfo, Alert, Animated, AppState, Keyboard, Modal, ScrollView, Text, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FinishWorkoutButton } from '../FinishWorkoutButton';
import { resetVideoUploadStoreForTests, useVideoUploadStore } from '../video-upload/store';
import { updateLaunch } from '@/features/update-notes/use-update-notes';
import { VideoAttachmentControls } from '../video-upload/VideoAttachmentControls';
import { BodyWeightSheet } from '@/features/history/BodyWeightSheet';
import { writeDailyWeight } from '@/features/settings/daily-weight';
import * as nativeVideo from '../video-upload/native';
import * as trimNative from '../video-upload/trim-native';
import { VideoTrimView } from '../video-upload/VideoTrimView';
import { CameraRecorder } from '../video-upload/CameraRecorder';
import { Toast, dismissToast } from '@/design/Toast';
import { NumberPad } from '@/design/NumberPad';
import { AnalyticsEvent, track } from '@/analytics';
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: unknown }).default);
jest.mock('expo-media-library', () => ({}));
jest.mock('expo-camera', () => ({ CameraView: 'CameraView', Camera: { getCameraPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }), getMicrophonePermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }), isAvailableAsync: async () => true } }));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
jest.mock('@/analytics', () => ({ ...jest.requireActual<typeof import('@/analytics')>('@/analytics'), track: jest.fn(async () => {}) }));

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
const upcoming: PlanDetail = { ...plan, id: '30000000-0000-4000-8000-000000000001', name: 'Next block', start_date: '2026-10-01', days: plan.days.map(day => ({ ...day, id: '40000000-0000-4000-8000-000000000001', plan_id: '30000000-0000-4000-8000-000000000001', exercises: day.exercises.map(ex => ({ ...ex, id: '50000000-0000-4000-8000-000000000001', plan_day_id: '40000000-0000-4000-8000-000000000001', sets: ex.sets.map(set => ({ ...set, id: '70000000-0000-4000-8000-000000000001', plan_exercise_id: '50000000-0000-4000-8000-000000000001' })) })) })) };
let renderer: ReactTestRenderer;
let client: QueryClient;
let servedPlan: PlanDetail;
let failCompletion = false;
let currentPlanID = plan.id;


beforeEach(() => {
  updateLaunch.used = false;
  jest.mocked(authenticatedRequest).mockClear();
  setLocaleOverride('en');
  mockNavigate.mockClear();
  jest.mocked(useFocusEffect).mockClear();
  failCompletion = false;
  currentPlanID = plan.id;
  useStudentTabsStore.setState({ trainingHandoff: null });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  servedPlan = plan;
  useSessionStore.setState({ user: { id: studentId, phone: '', role: 'coached_student', created_at: plan.created_at } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { gcTime: Infinity } } });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/plan-handoff')) return { current_plan_id: currentPlanID, plans: [servedPlan, upcoming].map((p, i) => ({ ...p, ...trainingCounts(p), handoff_status: p.id === currentPlanID ? 'current' : i ? 'upcoming' : 'past' })) } as never;
    if (path === `/plans/${upcoming.id}`) return upcoming as never;
    if (path.endsWith('/plans?include_all=true')) return { plans: [servedPlan, upcoming] } as never;
    if (path === '/coach/students') return { students: [{ id: studentId, name: 'Student', displayName: 'Student', display_name: 'Student', status: 'active' }] } as never;
    if (path.endsWith('/videos')) return { videos: [] } as never;
    if (path.endsWith('/plans')) return { plans: [servedPlan] } as never;
    if (path === `/plans/${plan.id}`) return servedPlan as never;
    if (path === '/exercises') return { exercises: [] } as never;
    if (path.endsWith('/onboarding')) return null as never;
    if (path.endsWith('/feedback')) return { items: [] } as never;
    if (path === '/sets/log') return { id: '90000000-0000-4000-8000-000000000000', logged_at: new Date().toISOString() } as never;
    if (path.endsWith('/weight-suggestions')) return { suggestions: [] } as never;
    if (path.includes('/sets')) return { logs: [] } as never;
    if (path.endsWith('/complete')) {
      if (failCompletion) throw new Error('Offline');
      if (options?.method === 'DELETE') { servedPlan = plan; currentPlanID = plan.id; return undefined as never; }
      servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date().toISOString() })) };
      currentPlanID = upcoming.id;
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
const expandExercise = async (id: string) => {
  const header = renderer.root.findAll(node => node.props.testID === `all-day-exercise-${id}` && node.props.onPress)[0];
  if (!header.props.accessibilityState.expanded) await act(async () => header.props.onPress());
};
const expandFirst = () => expandExercise(plan.days[0].exercises[0].id);
const tapFinish = async () => {
  await act(async () => renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress());
  await press(t('training.finish.confirm'));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 520)); });
};
const copy = () => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));
const press = async (label: string) => {
  await act(async () => { renderer.root.findAll(node => node.props.onPress && node.props.accessibilityLabel === label)[0].props.onPress(); });
};
afterEach(async () => {
  act(() => renderer?.unmount());
  client.clear();
  useSessionStore.setState({ user: null });
  setLocaleOverride(null);
  jest.restoreAllMocks();
  jest.useRealTimers();
  await AsyncStorage.clear();
  resetVideoUploadStoreForTests();
});

test('121 the next cycle can record, film and finish; its first logged set refreshes the active cycle', async () => {
  await mount();
  await press(t('student.trainingWeekStrip.next')); await settle();
  expect(copy()).toContain('New cycle');
  expect(copy()).not.toContain('Preview only');
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  await press('Back to current training'); await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  await press(t('student.trainingWeekStrip.next')); await settle();
  await expandExercise(upcoming.days[0].exercises[0].id);
  expect(renderer.root.findByType(VideoAttachmentControls).props.editable).toBe(true);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') currentPlanID = upcoming.id;
    return original(path, options);
  });
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('95'));
  await settle();
  expect(copy()).toContain('Next block · 4 weeks');
  expect(copy()).not.toContain('New cycle');
  expect(copy()).not.toContain('Back to current training');
});

const settle = async () => { await act(async () => { await new Promise(resolve => setTimeout(resolve, 35)); }); };
const enterTraining = async () => {
  await act(async () => { for (const [callback] of [...jest.mocked(useFocusEffect).mock.calls]) callback(); });
  await settle();
};
test('110 keeps the displayed cycle during refresh, then hands off on re-entry without showing a cycle notice', async () => {
  await mount();
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date().toISOString() })) };
  currentPlanID = upcoming.id;
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  await enterTraining();
  expect(copy()).toContain('Next block · 4 weeks');
  expect(copy()).not.toContain('Previous cycle complete. Your new cycle starts here.');
  act(() => renderer.unmount());
  await mount();
  expect(copy()).not.toContain('Previous cycle complete. Your new cycle starts here.');
});

const assertCurrentDetail = () => {
  expect(authenticatedRequest).toHaveBeenCalledWith(`/plans/${plan.id}`, expect.anything());
  expect(authenticatedRequest).not.toHaveBeenCalledWith(`/plans/${upcoming.id}`, expect.anything());
};
const assertFullList = () => expect(authenticatedRequest).toHaveBeenCalledWith(`/students/${studentId}/plans?include_all=true`, expect.anything());
async function mountProbe(Probe: () => null) {
  await act(async () => { renderer = create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>); });
  await settle(); await settle();
}
test('110 settings reminders read the current cycle', async () => {
  function Probe() { useReminderPreference(studentId); return null; }
  await mountProbe(Probe); assertCurrentDetail();
});
test('110 set sharing reads the current cycle', async () => {
  const candidates = await loadTodaySetRefCandidates(studentId);
  expect(candidates).toBeDefined(); assertCurrentDetail();
});
test('110 coach receiving reads the current cycle with coach identity', async () => {
  useSessionStore.setState({ user: { id: '10000000-0000-4000-8000-000000000002', phone: '', role: 'coach', created_at: plan.created_at } });
  await fetchPendingVideos(); assertCurrentDetail();
});
test('110 coach roster reads the current cycle with coach identity', async () => {
  useSessionStore.setState({ user: { id: '10000000-0000-4000-8000-000000000002', phone: '', role: 'coach', created_at: plan.created_at } });
  const rows = await loadRosterRows([{ id: studentId, displayName: 'Student', status: 'active', evaluationEndAt: null }], new Date(), client);
  expect(rows[0].trainingDays).toHaveLength(1); assertCurrentDetail();
});
test('110 coach detail reads the current cycle with coach identity', async () => {
  useSessionStore.setState({ user: { id: '10000000-0000-4000-8000-000000000002', phone: '', role: 'coach', created_at: plan.created_at } });
  function Probe() { useStudentDetail(studentId, new Date(), false); return null; }
  await mountProbe(Probe); assertCurrentDetail();
});
test('110 history requests the full list including the upcoming cycle', async () => {
  function Probe() { useHistoryViewModel(studentId); return null; }
  await mountProbe(Probe); assertFullList();
  expect(authenticatedRequest).toHaveBeenCalledWith(`/plans/${upcoming.id}`, expect.anything());
});
test('110 publication notice sees a future publication while its active detail stays current', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path.endsWith('/plans?include_all=true') ? { plans: [{ ...servedPlan, published_at: '2026-09-01T00:00:00Z' }, { ...upcoming, published_at: '2026-09-02T00:00:00Z' }] } as never : original(path, options));
  let notice: ReturnType<typeof useStudentPlanNotice> | undefined;
  function Probe() { notice = useStudentPlanNotice(studentId); return null; }
  await mountProbe(Probe); assertFullList(); assertCurrentDetail();
  expect(notice?.unread).toBe(true);
  expect(notice?.planNotice?.signature.planId).toBe(upcoming.id);
});
test('110 exercise note lookup requests the full list', async () => {
  const reference = { v: 1 as const, exercise_name: 'Squat', day_date: '2026-10-01', plan_day_id: upcoming.days[0].id, plan_exercise_id: upcoming.days[0].exercises[0].id, exercise_id: upcoming.days[0].exercises[0].exercise_id };
  await act(async () => { renderer = create(<QueryClientProvider client={client}><ChatExerciseNoteCard student outgoing message={{ body: 'Note', sender_id: studentId, exercise_ref: reference }} /></QueryClientProvider>); });
  await press(exerciseNoteTitle(reference)); await settle(); assertFullList();
});
test('110 set-sync metadata recovery requests the full list and writes against the original next-cycle exercise', async () => {
  const exercise = upcoming.days[0].exercises[0];
  const id = await ensureVideoSet(studentId, `${exercise.id}:0`, { plan_exercise_id: exercise.id, set_index: 0, logged_date: '2026-10-01', weight_kg: '80', reps: 5, rpe: null, completed: true, failed: false });
  assertFullList(); expect(id).toBe('90000000-0000-4000-8000-000000000000');
  expect(jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path === '/sets/log')?.[1]?.body).toMatchObject({ plan_exercise_id: exercise.id, logged_date: '2026-10-01' });
});

test('110 completion reward stays on the old day until closed and the next visit starts the new cycle', async () => {
  await mount();
  await tapFinish();
  await settle();
  const flow = renderer.root.findByType(WorkoutCompletionFlowView);
  expect(copy()).toContain('Strength · 4 weeks');
  await enterTraining();
  expect(copy()).toContain('Strength · 4 weeks');
  await act(async () => flow.props.onFinish({}));
  await enterTraining();
  expect(copy()).toContain('Next block · 4 weeks');
});
test('110 previous-cycle undo follows the server back to the old day without deleting any sets', async () => {
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date().toISOString() })) };
  currentPlanID = upcoming.id;
  await mount(); await press(t('student.trainingWeekStrip.previous')); await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  await press(t('student.todayWorkoutScreen.copy023')); await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path, options]) => options?.method === 'DELETE').map(([path]) => path)).toEqual([`/plans/days/${plan.days[0].id}/complete`]);
});
test('110 last-day pending completion preserves the cached old cycle on cold start', async () => {
  await saveWorkoutSnapshot(studentId, plan, []);
  const sync = accountSetSync(studentId); await sync.queue.ready;
  await sync.gate.arm(plan.days[0].id); await sync.gate.holdForNetwork(plan.days[0].id); await sync.gate.release(plan.days[0].id);
  currentPlanID = upcoming.id;
  await mount(); await enterTraining();
  expect(copy()).toContain('Strength · 4 weeks');
  expect(copy()).not.toContain('Next block · 4 weeks');
  await press(t('student.trainingWeekStrip.next')); await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  expect(copy()).not.toContain('Next block · 4 weeks');
});
test('110 uploads keep the old cycle mounted when the server current changes', async () => {
  await mount();
  useVideoUploadStore.setState({ records: { [`${studentId}:upload`]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploading', createdAt: 1 } } });
  currentPlanID = upcoming.id;
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await enterTraining();
  expect(copy()).toContain('Strength · 4 weeks');
});
test('121 browsing another plan does not replace the offline workout snapshot or create drafts', async () => {
  await mount(); await settle();
  const before = await readWorkoutSnapshot(studentId);
  const draftKeys = Object.keys(accountSetSync(studentId).queue.snapshot().drafts ?? {});
  await press(t('student.trainingWeekStrip.next')); await settle();
  expect(copy()).not.toContain('Preview only');
  expect((await readWorkoutSnapshot(studentId))?.plan.id).toBe(before?.plan.id);
  expect(Object.keys(accountSetSync(studentId).queue.snapshot().drafts ?? {})).toEqual(draftKeys);
});
test('110 navigation skips empty plans between the current and upcoming cycle', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const empty = { ...plan, id: '30000000-0000-4000-8000-000000000009', name: 'Empty', days: [] };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/plan-handoff')) return { current_plan_id: plan.id, plans: [plan, empty, upcoming].map((p, i) => ({ ...p, completed_training_days: 0, total_training_days: p.days.length, handoff_status: i === 0 ? 'current' : i === 1 ? 'past' : 'upcoming' })) } as never;
    if (path === `/plans/${empty.id}`) return empty as never;
    return original(path, options);
  });
  await mount(); await press(t('student.trainingWeekStrip.next')); await settle();
  expect(copy()).not.toContain('Preview only');
  expect(copy().some(text => text.startsWith('Next block'))).toBe(true);
});

test('110 opening the camera holds the original cycle through a late current-plan refresh', async () => {
  await AsyncStorage.setItem('video_upload_consent_v1', 'true');
  await mount(); await expandFirst();
  await press(t('student.videoAttachmentV3Controls.copy001')); await settle();
  expect(renderer.root.findAllByType(CameraRecorder)).toHaveLength(1);
  currentPlanID = upcoming.id;
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await enterTraining();
  expect(copy()).toContain('Strength · 4 weeks');
  expect(renderer.root.findAllByType(CameraRecorder)).toHaveLength(1);
});

test('121 browsing the next cycle retains the weight strip and its writer', async () => {
  await writeDailyWeight(studentId, true);
  await mount(); await press(t('student.trainingWeekStrip.next')); await settle();
  expect(renderer.root.findAllByProps({ testID: 'training.meetWeightStrip' }).length).toBeGreaterThan(0);
  const entry = renderer.root.findAll(node => node.props.onPress && node.props.accessibilityLabel === t('student.weightStrip.log'))[0];
  expect(entry.props.disabled).toBeFalsy();
  await act(async () => entry.props.onPress());
  expect(renderer.root.findAllByType(BodyWeightSheet)).toHaveLength(1);
});

test('110 an old workout snapshot remains editable offline before the first handoff cache exists', async () => {
  await saveWorkoutSnapshot(studentId, plan, []);
  jest.mocked(authenticatedRequest).mockRejectedValue(new Error('Offline'));
  await mount(); await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  expect(renderer.root.findAll(node => node.props.accessibilityRole === 'checkbox').length).toBeGreaterThan(0);
});

test('121 a background handoff never shows the retired preview dock', async () => {
  await mount(); await press(t('student.trainingWeekStrip.next')); await settle();
  servedPlan = { ...plan, days: plan.days.map(day => ({ ...day, completed_at: new Date().toISOString() })) };
  currentPlanID = upcoming.id;
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await settle();
  expect(copy()).not.toContain('Preview only');
  expect(renderer.root.findAllByProps({ testID: 'handoff-preview-dock' })).toHaveLength(0);
});

// A finished cycle must not be held by background state left on the phone (Android CN16, first real handoff).
const finishedPlan = (): PlanDetail => ({ ...plan, days: plan.days.map(day => ({ ...day, completed_at: '2026-09-01T12:00:00Z' })) });
const deferHandoff = () => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/plan-handoff')) await pending;
    return original(path, options);
  });
  return release;
};
const finishedColdStart = async () => {
  servedPlan = finishedPlan(); currentPlanID = upcoming.id;
  await saveWorkoutSnapshot(studentId, servedPlan, []);
};
const enterFinishedCycle = async (releaseHandoff?: () => void) => {
  await mount();
  await enterTraining();
  if (releaseHandoff) await act(async () => releaseHandoff());
  await settle(); await settle(); await settle();
};
test('110 a finished cycle hands off on cold start despite a rejected set left in the outbox', async () => {
  await finishedColdStart();
  const day = plan.days[0]; const exercise = day.exercises[0];
  await AsyncStorage.setItem(`training.set-sync.v1.${studentId}`, JSON.stringify({ confirmed: {}, pending: [{
    stableSetId: 'rejected', dayId: day.id, exerciseId: exercise.exercise_id, loggedDate: '2026-09-01',
    request: { plan_exercise_id: exercise.id, set_index: 0, weight_kg: 80, reps: 5, completed: true },
    log: { id: 'local:rejected', student_id: studentId, plan_day_id: null, plan_exercise_id: exercise.id, exercise_id: exercise.exercise_id,
      set_index: 0, weight_kg: '80', reps: 5, rpe: null, completed: true, failed: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' },
    id: 1, remove: false, status: 'failed', attempts: 1, retryAt: 0 }] }));
  await enterFinishedCycle();
  expect(copy()).toContain('Next block · 4 weeks');
});
test('110 a finished cycle hands off on cold start despite a stale waiting video from an earlier day', async () => {
  await finishedColdStart();
  const releaseHandoff = deferHandoff();
  useVideoUploadStore.setState({ records: { [`${studentId}:stale`]: { ...EMPTY_VIDEO_UPLOAD, status: 'waiting', createdAt: 1 } } });
  await enterFinishedCycle(releaseHandoff);
  expect(copy()).toContain('Next block · 4 weeks');
});
test('110 a finished cycle hands off on cold start while the completion gate still holds a day the server already settled', async () => {
  await finishedColdStart();
  const setLogId = '90000000-0000-4000-8000-000000000000';
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 1, records: { [`${studentId}:gate-set`]: { ...EMPTY_VIDEO_UPLOAD, status: 'failed', createdAt: 1, setLogId } } }));
  await AsyncStorage.setItem(`training.completion-gate.v1.${studentId}`, JSON.stringify({ [plan.days[0].id]: { completed: false, released: true,
    video: { sets: [{ stableSetId: 'gate-set', setLogId }], exerciseIds: [], heldAt: Date.now() - 3_600_000, timedOut: true } } }));
  await enterFinishedCycle();
  expect(copy()).toContain('Next block · 4 weeks');
});
test('110 a finished cycle still holds while a video upload is in flight', async () => {
  await finishedColdStart();
  const releaseHandoff = deferHandoff();
  useVideoUploadStore.setState({ records: { [`${studentId}:live`]: { ...EMPTY_VIDEO_UPLOAD, status: 'uploading', createdAt: Date.now() } } });
  await enterFinishedCycle(releaseHandoff);
  expect(copy()).toContain('Strength · 4 weeks');
});
test('110 skipping leftover state on a finished cycle reports which state it was', async () => {
  await finishedColdStart();
  const releaseHandoff = deferHandoff();
  useVideoUploadStore.setState({ records: { [`${studentId}:stale`]: { ...EMPTY_VIDEO_UPLOAD, status: 'waiting', createdAt: 1 } } });
  const tracked = jest.mocked(track);
  await enterFinishedCycle(releaseHandoff);
  expect(copy()).toContain('Next block · 4 weeks');
  expect(tracked).toHaveBeenCalledWith(AnalyticsEvent.ClientError, { domain: 'persistence', code: 'handoff.settled_skip.upload_waiting', screen: 'today_workout' });
});

const serveCompetitionCatalog = () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/exercises' ? { exercises: [{ id: plan.days[0].exercises[0].exercise_id, name: '竞技深蹲', name_en: 'Squat', exercise_type: 'main', main_lift_family: 'squat', is_competition_lift: true, competition_stance: null, muscle_groups: [], equipment: [], movement_pattern: null, created_by_coach_id: null, created_at: plan.created_at }] } as never : original(path, options));
};
const outlookButton = () => renderer.root.findAll(node => node.props.onPress && node.props.testID === 'cycle-outlook-entry');

test('114 only shows the capsule for a published plan containing competition lifts', async () => {
  await mount(); expect(outlookButton()).toHaveLength(0);
  act(() => renderer.unmount()); client.clear(); serveCompetitionCatalog();
  await mount(); expect(outlookButton().length).toBeGreaterThan(0);
  servedPlan = { ...plan, status: 'draft' };
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); }); await settle();
  expect(outlookButton()).toHaveLength(0);
});

test('114 tapping a column closes the sheet and selects its day in the existing all-day view', async () => {
  serveCompetitionCatalog();
  const second = { ...plan.days[0], id: '40000000-0000-4000-8000-000000000002', week_number: 2, exercises: plan.days[0].exercises.map(ex => ({ ...ex, id: '50000000-0000-4000-8000-000000000002', plan_day_id: '40000000-0000-4000-8000-000000000002' })) };
  servedPlan = { ...plan, days: [...plan.days, second] };
  await mount(); await act(async () => outlookButton()[0].props.onPress()); await settle();
  await act(async () => renderer.root.findAll(node => node.props.onPress && node.props.testID === 'cycle-outlook-squat-2')[0].props.onPress());
  expect(renderer.root.findAllByProps({ testID: 'cycle-outlook-sheet' })).toHaveLength(0);
  expect(copy()).toContain('W2');
  expect(renderer.root.findAllByProps({ testID: `all-day-exercise-${second.exercises[0].id}` }).length).toBeGreaterThan(0);
});

test('121 the upcoming header swaps the cycle outlook for the new-cycle badge and return control', async () => {
  serveCompetitionCatalog(); await mount();
  expect(outlookButton().length).toBeGreaterThan(0);
  await press(t('student.trainingWeekStrip.next')); await settle();
  expect(outlookButton()).toHaveLength(0);
  expect(copy()).toContain('Next block · 4 weeks');
  expect(copy()).toContain('New cycle');
  await press('Back to current training'); await settle();
  expect(outlookButton().length).toBeGreaterThan(0);
  expect(copy()).not.toContain('New cycle');
});

test('114 late-current-week positioning survives initial native clamping and all three rows follow a drag', async () => {
  const families = ['squat', 'bench', 'deadlift'] as const;
  const ids = families.map((_, index) => `60000000-0000-4000-8000-00000000000${index}`);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => path === '/exercises' ? { exercises: families.map((family, index) => ({ id: ids[index], name: family, name_en: family, exercise_type: 'main', main_lift_family: family, is_competition_lift: true, competition_stance: null, muscle_groups: [], equipment: [], movement_pattern: null, created_by_coach_id: null, created_at: plan.created_at })) } as never : original(path, options));
  servedPlan = { ...plan, plan_weeks: 12, days: Array.from({ length: 12 }, (_, index) => ({ ...plan.days[0], id: `40000000-0000-4000-8000-0000000000${String(index).padStart(2, '0')}`, week_number: index + 1, completed_at: index < 11 ? '2026-09-07T12:00:00Z' : null, exercises: families.map((_, familyIndex) => ({ ...plan.days[0].exercises[0], id: `50000000-0000-4000-8000-000000000${index}${familyIndex}`, exercise_id: ids[familyIndex] })) })) };
  await mount(); await act(async () => outlookButton()[0].props.onPress()); await settle();
  const rows = renderer.root.findAllByType(ScrollView).filter(node => node.props.horizontal);
  expect(rows).toHaveLength(3);
  const spies = rows.map(node => jest.spyOn(node.instance, 'scrollTo'));
  await act(async () => rows[0].props.onScroll({ nativeEvent: { contentOffset: { x: 416 } } }));
  rows.forEach(node => node.props.onContentSizeChange());
  spies.forEach(spy => expect(spy).toHaveBeenLastCalledWith({ x: 600, animated: false }));
  await act(async () => {
    rows[1].props.onScrollBeginDrag();
    rows[1].props.onScroll({ nativeEvent: { contentOffset: { x: 120 } } });
  });
  expect(spies[0]).toHaveBeenLastCalledWith({ x: 120, animated: false });
  expect(spies[2]).toHaveBeenLastCalledWith({ x: 120, animated: false });
});

test('121 a past training day with a partial record opens the next plan; its first result silently completes the earlier day', async () => {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const old = plan.days[0];
  const ex = old.exercises[0];
  const lastSet = { id: '90000000-0000-4000-8000-000000000004', student_id: studentId, plan_exercise_id: ex.id,
    exercise_id: ex.exercise_id, set_index: 0, weight_kg: '80', reps: 5, rpe: null, completed: true, failed: false,
    assumed: false, adhoc: false, logged_date: '2026-09-01', logged_at: '2026-09-01T12:00:00Z' };
  servedPlan = { ...plan, days: [{ ...old, exercises: [{ ...ex, sets: [...ex.sets, { ...ex.sets[0], id: 'second', set_number: 2 }] }] }] };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('/sets?')) return { logs: [lastSet] } as never;
    if (path === '/sets/log') {
      currentPlanID = upcoming.id;
      servedPlan = { ...servedPlan, days: [{ ...servedPlan.days[0], completed_at: new Date().toISOString(), actual_completion_date: lastSet.logged_date, completion_source: 'silent' }] };
    }
    return original(path, options);
  });
  await mount(); await settle();
  expect(copy()).toContain('Next block · 4 weeks');
  await press(t('student.trainingWeekStrip.previous')); await settle();
  expect(copy()).toContain('Strength · 4 weeks');
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
  await press(t('student.trainingWeekStrip.next')); await settle();
  const next = upcoming.days[0].exercises[0];
  await expandExercise(next.id);
  await press('Edit set 1');
  await act(async () => renderer.root.findByType(NumberPad).props.onChangeText('85'));
  await press('Hide keyboard'); await settle();
  expect(copy()).not.toContain('Back to current training');
  await press(t('student.trainingWeekStrip.previous')); await settle();
  expect(renderer.root.findAllByProps({ testID: 'training.completedDay' }).length).toBeGreaterThan(0);
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toHaveLength(0);
});

function expectedLegacyPlan(input: PlanDetail) {
  return {
    ...input,
    days: input.days.map(day => ({
      ...day,
      exercises: day.exercises.map(exercise => ({ ...exercise, tempo: null, tempo_label: null, tempo_text: null })),
    })),
  };
}

test('130 offline snapshots read CN27 plans and preserve reference fields despite an unknown lift', async () => {
  await saveWorkoutSnapshot(studentId, plan);
  expect((await readWorkoutSnapshot(studentId))?.plan).toEqual(expectedLegacyPlan(plan));

  const day = plan.days[0];
  const exercise = day.exercises[0];
  const original = exercise.sets[0];
  const reference = { ref_row_key: upcoming.days[0].exercises[0].id, ref_set_number: 4, ref_actual_kg: '190.25' };
  const sets = [
    { ...original, ...reference, pct_lift: null },
    { ...original, pct_lift: 'squat' as const },
    { ...original, pct_lift: 'future' as never },
  ];
  await saveWorkoutSnapshot(studentId, {
    ...plan, days: [{ ...day, exercises: [{ ...exercise, row_key: exercise.id, sets }] }],
  });
  expect((await readWorkoutSnapshot(studentId))?.plan.days[0].exercises[0]).toMatchObject({
    row_key: exercise.id,
    sets: [{ ...reference, pct_lift: null }, { pct_lift: 'squat' }, { pct_lift: null }],
  });
});

test('CN28 snapshot keeps old days and coach dates and the new snapshot keeps the date window', async () => {
  await saveWorkoutSnapshot(studentId, plan);
  expect((await readWorkoutSnapshot(studentId))?.plan).toEqual(expectedLegacyPlan(plan));
  const adjusted = { ...plan, week_date_options: [{ week_number: 1, dates: ['2026-09-01', '2026-09-02'] }],
    days: [{ ...plan.days[0], coach_date: '2026-09-01', shifted_to_date: '2026-09-02' }] };
  await saveWorkoutSnapshot(studentId, adjusted);
  const upgraded = { ...plan, days: adjusted.days };
  expect((await readWorkoutSnapshot(studentId))?.plan).toEqual(expectedLegacyPlan(upgraded));
  const current = { ...upgraded, date_window: { from: '2026-08-31', to: null } };
  await saveWorkoutSnapshot(studentId, current);
  expect((await readWorkoutSnapshot(studentId))?.plan).toEqual(expectedLegacyPlan(current));
});

async function waitForCalendarView(ready: () => boolean) {
  const deadline = jest.getRealSystemTime() + 3000;
  while (!ready() && jest.getRealSystemTime() < deadline) {
    await act(async () => { await new Promise<void>(resolve => setImmediate(resolve)); });
  }
  expect(ready()).toBe(true);
}

async function mountCalendarPlan() {
  dismissToast();
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /><Toast /></QueryClientProvider>); });
  await waitForCalendarView(() => renderer.root.findAllByType(TrainingWeekStrip).length === 1);
}

test('131 a cold PUT before the initial plan query updates both the offline snapshot and the first view', async () => {
  await saveWorkoutSnapshot(studentId, plan);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const change = { week: 1, day_id: plan.days[0].id, from_date: '2026-09-01', to_date: '2026-09-02', ordinal: 1, coach_date: '2026-09-01' };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/training-dates')) return { date_window: { from: '2026-08-31', to: null },
      days: [{ day_id: change.day_id, date: change.to_date, coach_date: change.from_date }] } as never;
    return original(path, options);
  });
  const first = new WeekDateSession(studentId, client);
  jest.useFakeTimers();
  await first.change(plan, [change]);
  jest.clearAllTimers();
  jest.useRealTimers();
  const session = new WeekDateSession(studentId, client);
  await session.restore();
  await session.flush();
  expect((await readWorkoutSnapshot(studentId))?.plan.days[0].shifted_to_date).toBe(change.to_date);
  expect(client.getQueryData(planKeys.detail(plan.id))).toMatchObject({ days: [{ shifted_to_date: change.to_date }] });
});

test('132 paging through a blank week keeps the workout without adding a Back to today link', async () => {
  servedPlan = { ...plan, days: [...plan.days, { ...plan.days[0], week_number: 3, id: 'w3' }] };
  await mount(); await settle();
  await press('Next week');
  expect(copy()).toContain('W1');
  expect(copy()).toContain('13');
  expect(copy()).not.toContain('Back to today');
  await press('Previous week');
  expect(copy()).toContain('31');
  await press('Next week'); await press('Next week');
  expect(copy()).toContain('W3');
  expect(copy()).not.toContain('Back to today');
  expect(copy()).not.toContain('New cycle');
});

const weekCell = (date: string) => renderer.root.findByProps({ testID: 'week-cell-' + date }).props;
const dateCell = (date: string) => renderer.root.findByProps({ testID: 'calendar-date-' + date }).props;
const longPressDate = (date: string) => act(async () => weekCell(date).onLongPress());
const chooseDate = (date: string) => act(async () => dateCell(date).onPress());
const confirmDate = () => press('Confirm');
const shifted = () => renderer.root.findByProps({ accessibilityLabel: 'Shift the rest' }).props.accessibilityState.checked;

function delayedPlan(to: string | null = null) {
  servedPlan = { ...plan, start_date: '2026-12-09', end_date: '2027-01-05', date_window: { from: '2026-12-09', to },
    days: Array.from({ length: 12 }, (_, i) => ({
      ...plan.days[0], id: i === 3 ? plan.days[0].id : 'training-' + i,
      week_number: 1 + Math.floor(i / 3), day_of_week: [1, 3, 4][i % 3],
      completed_at: i < 3 ? plan.created_at : null, shifted_to_date: i === 2 ? '2026-12-27' : null,
    })) };
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame'] });
  jest.setSystemTime(new Date(2026, 11, 28, 12));
}

async function moveDate(from: string, to: string) {
  await longPressDate(from);
  await chooseDate(to);
  await confirmDate();
  expect(weekCell(to).accessibilityState.selected).toBe(true);
}

function failDateSave(error = new ApiError('network', 'offline')) {
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/training-dates')) throw error;
    return original(path, options);
  });
}

test('143 offline rollback returns to the workout selected before the first of two moves', async () => {
  delayedPlan();
  failDateSave();
  await mountCalendarPlan();
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
  await moveDate('2026-12-18', '2026-12-28');
  await moveDate('2026-12-29', '2027-01-04');
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  expect(copy()).toContain(t('weekDates.offline'));
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
});

test('143 tapping the already selected workout still allows offline rollback', async () => {
  delayedPlan();
  failDateSave();
  await mountCalendarPlan();
  await moveDate('2026-12-18', '2026-12-28');
  await act(async () => weekCell('2026-12-28').onPress());
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
});

test.each(['page', 'workout'])('143 offline rollback respects a later choice of %s', async choice => {
  delayedPlan();
  failDateSave();
  await mountCalendarPlan();
  await moveDate('2026-12-18', '2026-12-28');
  if (choice === 'page') await press('Previous week');
  else await act(async () => weekCell('2026-12-30').onPress());
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  expect(copy()).toContain(t('weekDates.offline'));
  // Paging selected the completed Sunday. The tapped workout returns from Dec 30 to Dec 23.
  expect(weekCell(choice === 'page' ? '2026-12-27' : '2026-12-23').accessibilityState.selected).toBe(true);
});

test.each(['rescheduled', 'removed', 'rescheduled while editing'])('143 a 409 follows the refreshed plan when the original workout was %s', async change => {
  delayedPlan();
  failDateSave(new ApiError('network', 'changed', { status: 409 }));
  await mountCalendarPlan();
  await act(async () => weekCell('2026-12-19').onPress());
  await moveDate('2026-12-18', '2026-12-28');
  const editing = change === 'rescheduled while editing';
  if (editing) {
    await expandFirst();
    await press('Edit set 1');
  }
  servedPlan = { ...servedPlan, days: change === 'removed'
    ? servedPlan.days.filter(day => day.week_number !== 2)
    : servedPlan.days.map(day => day.id === 'training-5' ? { ...day, shifted_to_date: '2026-12-22' } : day) };
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  await waitForCalendarView(() => !renderer.root.findByType(TrainingWeekStrip).props.plan.days
    .some((day: PlanDetail['days'][number]) => day.id === 'training-5' && !day.shifted_to_date));
  expect(copy()).toContain(t('weekDates.conflict'));
  expect(weekCell(change === 'removed' ? '2026-12-23' : '2026-12-22').accessibilityState.selected).toBe(!editing);
  if (editing) expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
});

test('143 offline rollback only turns the page if the student has started editing the moved workout', async () => {
  delayedPlan();
  failDateSave();
  await mountCalendarPlan();
  await moveDate('2026-12-18', '2026-12-28');
  await expandFirst();
  await press('Edit set 1');
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  expect(weekCell('2026-12-18').accessibilityState.selected).toBe(true);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
});

test('143 a 409 with unchanged dates restores the blank week the student was viewing', async () => {
  delayedPlan();
  servedPlan = { ...servedPlan, days: servedPlan.days.filter(day => day.week_number === 2 || day.week_number === 4) };
  failDateSave(new ApiError('network', 'changed', { status: 409 }));
  await mountCalendarPlan();
  await press('Next week');
  await moveDate('2026-12-21', '2026-12-28');
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  expect(weekCell('2026-12-21').accessibilityState.selected).toBeFalsy();
  expect(renderer.root.findAllByProps({ testID: 'week-day-ring' })).toHaveLength(0);
});

test('143 a late failure leaves the next plan on screen', async () => {
  delayedPlan();
  servedPlan = { ...servedPlan, days: servedPlan.days.filter(day => day.week_number === 2) };
  failDateSave();
  await mountCalendarPlan();
  await moveDate('2026-12-18', '2026-12-28');
  await press('Next week');
  await waitForCalendarView(() => copy().includes('New cycle') && copy().includes(t('weekDates.offline')));
  expect(weekCell('2026-10-01').accessibilityState.selected).toBe(true);
});

test.each([false, true])('143 native preview moves in order, can be interrupted and respects reduced motion (%s)', async reduced => {
  delayedPlan();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
  const timing = jest.spyOn(Animated, 'timing');
  const strip = trainingWeekStrip(servedPlan, null, '2026-12-28');
  const confirm = jest.fn();
  await act(async () => {
    renderer = create(<TrainingDateCalendar strip={strip} source={strip.cells[3]} session={weekDatesFor(studentId, client)}
      timing={{ lead: 38, follow: 34, gap: 11, pause: 26, limit: 120 }} onCancel={jest.fn()} onConfirm={confirm} />);
  });
  await chooseDate('2026-12-28');
  const motions = timing.mock.calls.map(call => call[1]).filter(item => item.duration === 38 || item.duration === 34);
  expect(motions).toHaveLength(reduced ? 0 : 9);
  if (!reduced) {
    expect(motions[0]).toMatchObject({ delay: 0, duration: 38, useNativeDriver: true });
    expect(motions[1].delay).toBeGreaterThan(0);
    expect(motions[8].delay! + motions[8].duration!).toBeLessThanOrEqual(120);
  }
  await chooseDate('2026-12-21');
  await confirmDate();
  expect(confirm).toHaveBeenCalledWith([expect.objectContaining({ day_id: plan.days[0].id, to_date: '2026-12-21' }),
    expect.objectContaining({ to_date: '2026-12-22' }), expect.objectContaining({ to_date: '2026-12-23' }),
    expect.objectContaining({ to_date: '2026-12-24' })]);
});

test('143 long press previews both layouts, reselects, clears and confirms only the final layout before animation ends', async () => {
  delayedPlan();
  await mountCalendarPlan();
  await longPressDate('2026-12-16');
  expect(renderer.root.findByProps({ accessibilityLabel: 'W2D1 Wed 12/16' })).toBeTruthy();
  expect(shifted()).toBe(false);
  expect(renderer.root.findByProps({ accessibilityLabel: 'Confirm' }).props.disabled).toBe(true);
  await chooseDate('2026-12-28');
  expect(dateCell('2026-12-29').accessibilityLabel).toContain('W2D2');
  expect(dateCell('2027-01-05').accessibilityLabel).toContain('W4D3');
  await press('Shift the rest');
  expect(dateCell('2026-12-30').accessibilityLabel).toContain('W2D2');
  expect(dateCell('2027-01-14').accessibilityLabel).toContain('W4D3');
  expect(renderer.root.findByProps({ accessibilityLabel: 'W2D1 12/16 → Mon 12/28' })).toBeTruthy();
  await chooseDate('2026-12-26');
  expect(dateCell('2026-12-26').accessibilityState.selected).toBe(true);
  await chooseDate('2026-12-16');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Confirm' }).props.disabled).toBe(true);
  expect(dateCell('2026-12-18').accessibilityLabel).toContain('W2D2');
  expect(weekDatesFor(studentId, client).state.getState().pending).toHaveLength(0);
  await chooseDate('2026-12-28');
  await confirmDate();
  await waitForCalendarView(() => renderer.root.findAllByProps({ testID: 'week-cell-2026-12-28' }).length > 0);
  expect(weekCell('2026-12-28').accessibilityState.selected).toBe(true);
  expect(copy()).toContain('Shifted by 12 days');
  expect(weekDatesFor(studentId, client).state.getState().undoable?.changes.at(-1)?.to_date).toBe('2027-01-14');
  await press('Undo');
  await waitForCalendarView(() => renderer.root.findAllByProps({ testID: 'week-cell-2026-12-16' }).length > 0);
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
});

test('143 returning to the original date announces the unchanged heading, and a new plan dismisses the calendar', async () => {
  delayedPlan();
  const announcement = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  await mountCalendarPlan();
  await longPressDate('2026-12-16');
  await chooseDate('2026-12-28');
  expect(announcement).toHaveBeenLastCalledWith('W2D1 12/16 → Mon 12/28');
  await chooseDate('2026-12-16');
  expect(announcement).toHaveBeenLastCalledWith('W2D1 Wed 12/16');
  await chooseDate('2026-12-28');
  currentPlanID = upcoming.id;
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.handoff(studentId) }); });
  await waitForCalendarView(() => !copy().includes('Shift the rest'));
  expect(weekDatesFor(studentId, client).state.getState().pending).toHaveLength(0);
});

test('143 the initial scroll waits for the date rows, then preserves a later choice when the heading grows', async () => {
  delayedPlan();
  await mountCalendarPlan();
  await longPressDate('2026-12-16');
  const grid = renderer.root.findByType(TrainingDateCalendar).findByType(ScrollView);
  const scroll = jest.spyOn(grid.instance, 'scrollTo').mockClear();
  const layout = (height: number) => act(() => grid.props.onLayout({ nativeEvent: { layout: { width: 328, height } } }));
  layout(90);
  expect(scroll).not.toHaveBeenCalled();
  act(() => grid.props.onContentSizeChange(328, 392));
  expect(scroll).toHaveBeenCalledWith({ y: 28, animated: false });
  await chooseDate('2026-12-28');
  layout(70);
  expect(scroll).toHaveBeenCalledTimes(1);
});

test('143 foregrounding on the next gym day retains the preview and the underlying selection', async () => {
  delayedPlan();
  const subscriptions = jest.spyOn(AppState, 'addEventListener');
  await mountCalendarPlan();
  await act(async () => weekCell('2026-12-18').onPress());
  await longPressDate('2026-12-16');
  await chooseDate('2026-12-28');
  const listeners = subscriptions.mock.calls.filter(([event]) => event === 'change').map(([, fn]) => fn);
  act(() => listeners.forEach(fn => fn('background')));
  jest.setSystemTime(new Date(2026, 11, 29, 5));
  await act(async () => listeners.forEach(fn => fn('active')));
  expect(dateCell('2026-12-28').accessibilityState.selected).toBe(true);
  await press('Cancel');
  expect(weekCell('2026-12-18').accessibilityState.selected).toBe(true);
  expect(weekDatesFor(studentId, client).state.getState().pending).toHaveLength(0);
});

test('143 Reset previews the saved coach dates, cancel keeps changes, further picks use the reset baseline', async () => {
  delayedPlan();
  servedPlan = { ...servedPlan, days: servedPlan.days.map((day, i) => {
    if (i < 3) return day;
    return { ...day, coach_date: ['2026-12-16', '2026-12-18', '2026-12-19', '2026-12-23', '2026-12-25',
      '2026-12-26', '2026-12-30', '2027-01-01', '2027-01-02'][i - 3],
    shifted_to_date: ['2026-12-28', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-06',
      '2027-01-07', '2027-01-11', '2027-01-13', '2027-01-14'][i - 3] };
  }) };
  await mountCalendarPlan();
  await longPressDate('2026-12-28');
  await press('Reset');
  expect(dateCell('2026-12-16').accessibilityState.selected).toBe(true);
  expect(copy()).not.toContain('Reset');
  await press('Cancel');
  expect(weekCell('2026-12-28').accessibilityState.selected).toBe(true);
  await longPressDate('2026-12-28');
  await press('Reset');
  await chooseDate('2026-12-17');
  expect(dateCell('2026-12-18').accessibilityLabel).toContain('W2D2');
  await press('Reset');
  await confirmDate();
  await waitForCalendarView(() => renderer.root.findAllByProps({ testID: 'week-cell-2026-12-16' }).length > 0);
  expect(copy()).toContain('Original dates restored');
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
  await press('Undo');
});

test('143 Reset on a fresh plan clears previews and reversing a pending batch has no net write', async () => {
  delayedPlan();
  await mountCalendarPlan();
  await longPressDate('2026-12-16');
  expect(copy()).not.toContain('Reset');
  await chooseDate('2026-12-28');
  await press('Reset');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Confirm' }).props.disabled).toBe(true);
  await chooseDate('2026-12-28');
  await confirmDate();
  await waitForCalendarView(() => renderer.root.findAllByProps({ testID: 'week-cell-2026-12-28' }).length > 0);
  await longPressDate('2026-12-28');
  await press('Reset');
  await confirmDate();
  expect(weekDatesFor(studentId, client).state.getState().pending).toHaveLength(0);
  expect(copy()).not.toContain('Undo');
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/training-dates'))).toBe(false);
});

test.each(['cancel', 'outside', 'back'])('143 %s discards a preview and leaves the original selection', async how => {
  delayedPlan();
  await mountCalendarPlan();
  await longPressDate('2026-12-18');
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
  await chooseDate('2026-12-28');
  if (how === 'cancel') await press('Cancel');
  if (how === 'outside') await act(async () => renderer.root.findByProps({ testID: 'calendar-backdrop' }).props.onPress());
  if (how === 'back') await act(async () => renderer.root.findAllByType(Modal)
    .find(modal => modal.findAllByProps({ testID: 'calendar-backdrop' }).length)!.props.onRequestClose());
  expect(copy()).not.toContain('Shift the rest');
  expect(weekCell('2026-12-16').accessibilityState.selected).toBe(true);
  expect(weekDatesFor(studentId, client).state.getState().pending).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path.endsWith('/training-dates'))).toBe(false);
});

test('143 next-plan hint is in the modal on a direct tap or invalidated shift and the switch persists on cancel', async () => {
  delayedPlan('2027-01-13');
  await mountCalendarPlan();
  await longPressDate('2026-12-17');
  expect(dateCell('2026-12-27').accessibilityLabel).toContain('Completed');
  expect(dateCell('2026-12-27').disabled).toBe(true);
  expect(dateCell('2026-12-08').disabled).toBe(true);
  expect(dateCell('2026-12-28').accessibilityLabel).toContain('Today');
  await chooseDate('2026-12-28');
  await press('Shift the rest');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Confirm' }).props.disabled).toBe(true);
  expect(dateCell('2026-12-16').accessibilityState.selected).toBe(true);
  const hint = () => renderer.root.findAllByType(Modal).some(modal =>
    modal.findAllByType(Text).some(node => node.props.children === 'Any later would overlap your next plan.'));
  expect(hint()).toBe(true);
  await press('Cancel');
  await longPressDate('2026-12-16');
  expect(shifted()).toBe(true);
  expect(hint()).toBe(false);
  await chooseDate('2026-12-28');
  expect(hint()).toBe(true);
  await press('Cancel');
});

test('143 Reset never moves a following workout beyond the next plan', async () => {
  servedPlan = { ...plan, date_window: { from: '2026-09-01', to: '2026-09-06' }, days: [
    { ...plan.days[0], coach_date: '2026-09-06' },
    { ...plan.days[0], day_of_week: 6, id: 'done', completed_at: plan.created_at },
  ] };
  await mountCalendarPlan();
  await longPressDate('2026-09-01');
  await press('Reset');
  expect(copy()).toContain('Any later would overlap your next plan.');
  expect(renderer.root.findByProps({ accessibilityLabel: 'Confirm' }).props.disabled).toBe(true);
  await press('Cancel');
});

test.each(['completed', 'rescheduled', 'shortened', 'following completed'])('143 calendar closes without saving if a refreshed plan is %s', async reason => {
  delayedPlan();
  await mountCalendarPlan();
  await longPressDate('2026-12-16');
  await chooseDate('2026-12-28');
  servedPlan = { ...servedPlan, date_window: reason === 'shortened' ? { from: servedPlan.start_date, to: '2027-01-04' } : servedPlan.date_window,
    days: servedPlan.days.map((day, i) =>
    (reason === 'completed' && i === 3) || (reason === 'following completed' && i === 4) ? { ...day, completed_at: plan.created_at }
    : reason === 'rescheduled' && i === 5 ? { ...day, shifted_to_date: '2026-12-20' } : day) };
  await act(async () => { client.setQueryData(planKeys.detail(plan.id), servedPlan); });
  await waitForCalendarView(() => !copy().includes('Shift the rest'));
  expect(copy().includes('Your coach updated the plan. Try again.')).toBe(reason !== 'completed');
  expect(weekDatesFor(studentId, client).state.getState().pending).toHaveLength(0);
  dismissToast();
});

test('132 moving Sunday across a plan week selects it, undo returns to Tuesday and normal paging flushes once', async () => {
  const sunday = { ...plan.days[0], week_number: 2, id: 'sun', shifted_to_date: '2026-09-06' };
  servedPlan = { ...plan, days: [...plan.days, sunday], date_window: { from: '2026-09-01', to: null } };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/training-dates')) return { date_window: servedPlan.date_window, days: [
      { day_id: sunday.id, date: '2026-09-07', coach_date: '2026-09-06' },
      { day_id: plan.days[0].id, date: '2026-09-01', coach_date: null },
    ] } as never;
    return original(path, options);
  });
  const move = async () => {
    await act(async () => weekCell('2026-09-06').onAccessibilityAction({ nativeEvent: { actionName: 'changeDate' } }));
    await chooseDate('2026-09-07');
    await confirmDate();
  };
  const puts = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/training-dates'));
  await mountCalendarPlan();
  await move();
  expect(copy()).toContain('W2');
  expect(copy()).toContain('Sun → next Mon');
  expect(renderer.root.findByProps({ testID: 'week-cell-2026-09-07' }).props.accessibilityState.selected).toBe(true);
  await press('Undo');
  expect(copy()).toContain('W1');
  expect(renderer.root.findByProps({ testID: 'week-cell-2026-09-01' }).props.accessibilityState.selected).toBe(true);
  expect(puts()).toHaveLength(0);
  await move();
  await press('Previous week');
  expect(puts()).toHaveLength(1);
  expect(copy()).not.toContain('Undo');
});

test('143 changing another workout pages without changing selection or closing an open editor', async () => {
  const sunday = { ...plan.days[0], week_number: 2, id: 'sun', shifted_to_date: '2026-09-06' };
  servedPlan = { ...plan, days: [...plan.days, sunday], date_window: { from: '2026-09-01', to: null } };
  await mountCalendarPlan();
  await expandFirst();
  await press('Edit set 1');
  await longPressDate('2026-09-06');
  await chooseDate('2026-09-07');
  expect(copy()).toContain('W1');
  expect(copy()).not.toContain('Undo');
  await confirmDate();
  expect(copy()).toContain('Sun → next Mon');
  expect(copy()).toContain('W1');
  expect(renderer.root.findByProps({ testID: 'week-cell-2026-09-07' }).props.accessibilityState.selected).toBe(false);
  expect(renderer.root.findAllByType(NumberPad)).toHaveLength(1);
  await press('Undo');
});

test('132 a CN28 plan without a date window has calendar paging but no moves', async () => {
  const legacy = { ...plan, week_date_options: [{ week_number: 1, dates: ['2026-09-01', '2026-09-02'] }] };
  servedPlan = legacy;
  await mountCalendarPlan();
  expect(copy()).toContain('31');
  expect(copy()).toContain('6');
  expect(renderer.root.findAll(node => node.props.accessibilityActions?.some((a: { name: string }) => a.name === 'changeDate'))).toHaveLength(0);
});

test('132 a deep-linked workout reflects the entire saved plan and loss of a date window', async () => {
  servedPlan = { ...plan, date_window: { from: '2026-08-31', to: null },
    days: [...plan.days, { ...plan.days[0], id: 'wed', day_of_week: 2 }] };
  useStudentTabsStore.setState({ trainingHandoff: { plan: servedPlan, dayID: servedPlan.days[0].id, existingLogs: [] } });
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/training-dates')) return { days: [
      { day_id: plan.days[0].id, date: '2026-08-31', coach_date: '2026-09-01' },
      { day_id: 'wed', date: '2026-09-04', coach_date: null },
    ] } as never;
    return original(path, options);
  });
  await mountCalendarPlan();
  await longPressDate('2026-09-01');
  await chooseDate('2026-08-31');
  await confirmDate();
  await act(async () => { await weekDatesFor(studentId, client).flush(); });
  await waitForCalendarView(() => renderer.root.findAll(node => node.props.accessibilityLabel?.startsWith('W1D2, Fri')).length > 0);
  expect(renderer.root.findAll(node => node.props.accessibilityActions?.some((a: { name: string }) => a.name === 'changeDate'))).toHaveLength(0);
  expect(renderer.root.findAll(node => node.props.accessibilityLabel?.startsWith('W1D2, Fri')).length).toBeGreaterThan(0);
});

function trainingCounts(p: PlanDetail) {
  const days = p.days.filter(d => d.skip?.status !== 'approved');
  return { total_training_days: days.length, completed_training_days: days.filter(d => d.completed_at).length };
}

function noticeFixture(id: string) {
  const coach = '20000000-0000-4000-8000-000000000000';
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  servedPlan = { ...plan, coach_id: coach, published_at: plan.created_at, date_window: { from: plan.start_date, to: null } };
  const fixture = {
    binding: { id, student_id: studentId, coach_id: coach, status: 'accepted', coach_display_name: 'Alex',
      responded_at: '2026-08-01T00:00:00Z', ended_at: null as string | null },
    empty: false, next: false, offline: false, history: [] as object[],
    upcoming: { ...upcoming, coach_id: coach, published_at: upcoming.created_at },
  };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/bind-requests/mine') return { bind_request: { ...fixture.binding } } as never;
    if (path === '/me/intros') return { seen: [] } as never;
    if (path === '/me/intros/student_update_1' || path === '/me/intros/student_update_2' || path === '/me/intros/student_update_3') return undefined as never;
    if (path.startsWith('/self-train/workouts?')) return { workouts: [], has_more: false, next: 0 } as never;
    if (path.includes('/sets?')) return { logs: fixture.history } as never;
    if (path === '/plans/' + upcoming.id) return fixture.upcoming as never;
    if (path.endsWith('/plan-handoff')) {
      if (fixture.offline) throw new Error('offline');
      if (fixture.empty) return { current_plan_id: null, plans: [] } as never;
      const plans = fixture.next ? [servedPlan, fixture.upcoming] : [servedPlan];
      const current = plans.find(p => p.days.some(d => !d.completed_at && d.skip?.status !== 'approved')) ?? plans.at(-1)!;
      return { current_plan_id: current.id, plans: plans.map((p, i) => ({ ...p, ...trainingCounts(p),
        handoff_status: p === current ? 'current' : i && trainingCounts(p).total_training_days > trainingCounts(p).completed_training_days ? 'upcoming' : 'past' })) } as never;
    }
    return original(path, options);
  });
  return fixture;
}

async function openNotices() {
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, '{"settingsSeen":true}');
  await mount(); await settle(); await settle();
}

test('134 first plan wins over update sheet, accept stays on the same day and persists across a cold mount', async () => {
  const first = noticeFixture('first');
  first.history = [{ student_id: studentId, logged_date: '2026-07-01', logged_at: '2026-07-01T12:00:00Z', plan_day_id: 'prior', completed: true }];
  await openNotices();
  expect(copy()).toContain('Alex published a new plan');
  expect(copy()).toContain('Strength · W1 · 1 session');
  expect(copy()).not.toContain('What’s new');
  await press('Accept plan');
  await settle();
  expect(copy()).toContain('New plan accepted');
  expect(copy()).not.toContain('What’s new');
  expect(copy()).toContain('Strength · 4 weeks');
  act(() => renderer.unmount());
  client.clear();
  await openNotices();
  expect(copy()).not.toContain('Accept plan');
  expect(copy()).not.toContain('What’s new');
});

async function reloadPlans() {
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await settle(); await settle();
}

test('134 Android back snoozes until a foreground return after 04:00, close allows genuinely new content', async () => {
  const clock = jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
  clock.setSystemTime(new Date(2026, 11, 24, 3, 55));
  const subscriptions = jest.spyOn(AppState, 'addEventListener');
  noticeFixture('return');
  servedPlan = { ...servedPlan, date_window: undefined };
  await openNotices();
  const change = subscriptions.mock.calls.filter(([event]) => event === 'change').map(([, fn]) => fn);
  const resume = async (minute: number) => {
    act(() => change.forEach(f => f('background')));
    clock.setSystemTime(new Date(2026, 11, 24, 3, minute));
    act(() => change.forEach(f => f('active')));
    await settle(); await settle();
  };
  const dialog = renderer.root.findAllByType(Modal).find(m => m.findAllByProps({ accessibilityLabel: 'Accept plan' }).length)!;
  act(() => dialog.props.onRequestClose());
  await resume(59);
  expect(copy()).not.toContain('Accept plan');
  await resume(60);
  expect(copy()).toContain('Accept plan');
  await press('Close');
  await reloadPlans();
  expect(copy()).not.toContain('Accept plan');
  servedPlan = { ...servedPlan, days: [...servedPlan.days, { ...plan.days[0], id: 'new', week_number: 2 }] };
  await reloadPlans();
  expect(copy()).toContain('Strength · W1–W2 · 2 sessions');
});

const receiptKey = (id: string) => 'training.plan-notice.v1.' + studentId + '.' + id;

const noticeRecord = (received: Record<string, number[]>, known = received) =>
  JSON.stringify({ received, known, trainedBefore: false });
const w1 = { [plan.id]: [1, 1, 0] };
const bothCycles = { ...w1, [upcoming.id]: [1, 1, 0] };

test.each(['set', 'finish'])('134 %s after Close accepts both the new cycle and extension without changing plans', async action => {
  const fixture = noticeFixture(action);
  await openNotices();
  await press('Accept plan');
  fixture.next = true;
  servedPlan = { ...servedPlan, days: [...servedPlan.days, { ...plan.days[0], id: 'second', week_number: 2 }] };
  await reloadPlans();
  expect(copy()).toContain('Next block · W1 · 1 session');
  expect(copy()).toContain('Keep training your current cycle. Swipe ahead to see the new plan.');
  await press('Close');
  expect(copy()).not.toContain('Alex added more training');
  if (action === 'finish') await tapFinish();
  else await press('Complete set 1');
  await settle(); await settle();
  const positions = { [plan.id]: [2, 1, 0], [upcoming.id]: [1, 1, 0] };
  expect(JSON.parse((await AsyncStorage.getItem(receiptKey(action)))!)).toEqual({
    received: positions, known: positions, trainedBefore: false,
  });
});

test('134C5 finishing again after a cancelled finish still accepts what is already known', async () => {
  const fixture = noticeFixture('again');
  await openNotices();
  await press('Accept plan');
  // Leaving the day during the first finish keeps its unreleased intent.
  await act(async () => { await accountSetSync(studentId).gate.arm(plan.days[0].id, undefined, {}); });
  fixture.next = true;
  await reloadPlans();
  await press('Close');
  await tapFinish();
  await settle(); await settle();
  expect(JSON.parse((await AsyncStorage.getItem(receiptKey('again')))!).received).toMatchObject({ [upcoming.id]: [1, 1, 0] });
});

// Deliver the saved-check signal in isolation. Editing a result here would
// acknowledge the new publication and independently block notices during training.
function startCheckedRest() {
  const timer: RestTimerHandle = renderer.root.findByType(RestTimer).props.ref.current;
  const row = renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0];
  act(() => timer.startForSet({ exerciseName: 'Bench', accessory: false, prescribed: row.planSet.rest_seconds }, row.stableSetId));
}

async function waitForNotice() {
  const deadline = Date.now() + 2_000;
  while (!copy().includes('Accept plan')) {
    if (Date.now() >= deadline) throw new Error('Plan notice did not appear');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
}

test('134 rest timer blocks a newly published plan until it stops', async () => {
  const fixture = twoSetNotice('rest');
  await openNotices();
  await press('Accept plan');
  startCheckedRest();
  fixture.next = true;
  await reloadPlans();
  expect(copy()).not.toContain('Accept plan');
  await press('Expand rest timer');
  await press('End');
  await waitForNotice();
  expect(copy()).toContain('Accept plan');
});

test('134 upgrade with a previous failed set silently accepts, then introduces only new dates', async () => {
  const fixture = noticeFixture('upgrade');
  fixture.history = [{ student_id: studentId, logged_date: '2026-08-21', logged_at: '2026-08-21T16:00:00Z', plan_day_id: 'earlier', failed: true }];
  await openNotices();
  expect(copy()).not.toContain('Accept plan');
  expect(await AsyncStorage.getItem(receiptKey('upgrade'))).toBe(noticeRecord(w1));
  await press('Next');
  await press('Next');
  await press('Next');
  await press('Next');
  await press('Got it');
  servedPlan = { ...servedPlan, days: [...servedPlan.days, { ...plan.days[0], id: 'added', day_of_week: 3, shifted_to_date: '2026-12-30' }] };
  await reloadPlans();
  expect(copy()).toContain('Strength · 1 session added to W1');
  await press('Accept plan');
  expect(copy()).toContain('Accepted. 1 session added to W1');
});

test.each([false, true])('134 restored offline result counts only for initialization (existing receipt: %s)', async existing => {
  noticeFixture('queued');
  if (existing) await AsyncStorage.setItem(receiptKey('queued'), noticeRecord({}));
  const day = servedPlan.days[0];
  const ex = day.exercises[0];
  await AsyncStorage.setItem('training.set-sync.v1.' + studentId, JSON.stringify({ confirmed: {}, pending: [{
    id: 1, stableSetId: 'queued', dayId: day.id, exerciseId: ex.exercise_id, remove: false, status: 'failed', attempts: 1,
    request: { plan_exercise_id: ex.id, set_index: 0, weight_kg: '80', reps: 5, completed: false, failed: true },
    log: { id: 'local:queued', student_id: studentId, plan_exercise_id: ex.id, exercise_id: ex.exercise_id,
      set_index: 0, weight_kg: '80', reps: 5, completed: false, failed: true, logged_date: plan.start_date, logged_at: '2026-09-01T12:00:00Z' },
  }] }));
  servedPlan = { ...servedPlan, days: [day, { ...day, id: 'other', week_number: 2 }] };
  await openNotices();
  const known = { [plan.id]: [2, 1, 0] };
  expect(await AsyncStorage.getItem(receiptKey('queued'))).toBe(noticeRecord(existing ? {} : known, known));
});

test('134 notification refresh can deliver the very first plan to an already mounted empty tab', async () => {
  const fixture = noticeFixture('empty');
  fixture.empty = true;
  await openNotices();
  expect(copy()).not.toContain('Accept plan');
  fixture.empty = false;
  await reloadPlans();
  await settle();
  expect(copy()).toContain('Accept plan');
});

test('134 recording during handoff fallback immediately receives only the known days', async () => {
  const fixture = noticeFixture('offline');
  const ex = plan.days[0].exercises[0];
  const day = { ...plan.days[0], exercises: [{ ...ex, sets: [...ex.sets, { ...ex.sets[0], id: 'extra', set_number: 2 }] }] };
  servedPlan = { ...servedPlan, date_window: undefined, days: [day, { ...day, id: 'new', week_number: 2 }] };
  await openNotices();
  await press('Close');
  fixture.offline = true;
  await reloadPlans();
  const known = { [plan.id]: [2, 1, 0] };
  expect(await AsyncStorage.getItem(receiptKey('offline'))).toBe(noticeRecord({}, known));
  await press('Complete set 1');
  await settle(); await settle();
  expect(await AsyncStorage.getItem(receiptKey('offline'))).toBe(noticeRecord(known));
  fixture.offline = false;
  fixture.next = true;
  fixture.upcoming = { ...fixture.upcoming, published_at: '2099-01-01T00:00:00Z', updated_at: '2099-01-01T00:00:00Z' };
  await reloadPlans();
  expect(await AsyncStorage.getItem(receiptKey('offline'))).toBe(noticeRecord(known, { ...known, [upcoming.id]: [1, 1, 0] }));
});

test('134 startup overlay holds both dialogs, then the next cycle is accepted without switching days', async () => {
  const fixture = noticeFixture('overlay');
  fixture.next = true;
  await AsyncStorage.setItem(receiptKey('overlay'), noticeRecord(w1));
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, '{"settingsSeen":true}');
  const tree = (blocked: boolean) => <QueryClientProvider client={client}>
    <StartupOverlayContext.Provider value={blocked}><TodayWorkoutView /></StartupOverlayContext.Provider>
  </QueryClientProvider>;
  await act(async () => { renderer = create(tree(true)); });
  await settle(); await settle();
  expect(copy()).not.toContain('Accept plan');
  expect(copy()).not.toContain('What’s new');
  act(() => renderer.update(tree(false)));
  await settle();
  expect(copy()).toContain('Next block · W1 · 1 session');
  await press('Accept plan');
  expect(copy()).toContain('Strength · 4 weeks');
  expect(renderer.root.findByProps({ testID: 'week-cell-2026-09-01' }).props.accessibilityState.selected).toBe(true);
  expect(copy()).not.toContain('What’s new');
  await press('Next week');
  await settle();
  expect(copy()).toContain('Next block · 4 weeks');
});

test('134 ended binding is disabled and a new binding to the same coach gets a separate first notice', async () => {
  const fixture = noticeFixture('before');
  servedPlan = { ...servedPlan, date_window: undefined };
  fixture.binding.ended_at = '2026-09-01T12:00:00Z';
  await openNotices();
  expect(await AsyncStorage.getItem(receiptKey('before'))).toBeNull();
  expect(copy()).not.toContain('Accept plan');
  // Rebind on the next training day, after the September 1 history below.
  fixture.binding = { ...fixture.binding, ended_at: null, id: 'after', responded_at: new Date(2026, 8, 2, 4).toISOString() };
  servedPlan = { ...servedPlan, published_at: '2026-09-01T00:00:00Z' };
  fixture.next = true;
  fixture.upcoming = { ...fixture.upcoming, published_at: '2026-09-03T00:00:00Z' };
  fixture.history = [{ student_id: studentId, logged_at: '2026-09-01T12:00:00Z', logged_date: '2026-09-01', completed: true }];
  await act(async () => { await client.invalidateQueries(); });
  await settle(); await settle();
  expect(copy()).toContain('Next block · W1 · 1 session');
  await press('Accept plan');
  expect(await AsyncStorage.getItem(receiptKey('after'))).toBe(noticeRecord({ [upcoming.id]: [1, 1, 0] }));
  fixture.binding.ended_at = '2026-10-01T00:00:00Z';
  await act(async () => { await client.invalidateQueries({ queryKey: bindKeys.mine }); });
  await settle();
  expect(copy()).not.toContain('Accept plan');
});

test('134 handoff fallback, stale or failed detail never initialize the local record', async () => {
  const fixture = noticeFixture('stale');
  servedPlan = { ...servedPlan, date_window: undefined };
  fixture.offline = true;
  fixture.next = true;
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let mode = 'stale';
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/plans/' + upcoming.id) {
      if (mode === 'stale') return { ...fixture.upcoming, updated_at: '2026-06-01T00:00:00Z' } as never;
      if (mode === 'failed') throw new Error('unavailable');
    }
    return request(path, options);
  });
  await openNotices();
  expect(await AsyncStorage.getItem(receiptKey('stale'))).toBeNull();
  expect(copy()).not.toContain('Accept plan');
  fixture.offline = false;
  await reloadPlans();
  expect(await AsyncStorage.getItem(receiptKey('stale'))).toBeNull();
  mode = 'failed';
  await reloadPlans();
  expect(await AsyncStorage.getItem(receiptKey('stale'))).toBeNull();
  mode = 'fresh';
  await reloadPlans();
  expect(copy()).toContain('Accept plan');
  const reads = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/plans/' + upcoming.id).length;
  const count = reads();
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.handoff(studentId) }); });
  await settle();
  expect(reads()).toBe(count);
  await reloadPlans();
  expect(reads()).toBe(count);
});

test('134 dark reduced-motion extension lists effective dates in W order, including a cross-month Monday', () => {
  setLocaleOverride('zh');
  const days = ['2026-12-30', '2027-01-01', '2027-01-02', '2027-01-04', '2027-01-13', '2027-01-20', '2027-01-27'];
  const accept = jest.fn();
  act(() => { renderer = create(<ColorSchemeProvider scheme="dark"><DeferMotionPreference.Provider value>
    <PlanNoticeDialog coach="陈教练" accept={accept} dismiss={jest.fn()} notice={{
      id: 'p', name: '冬季力量期', status: 'current', kind: 'extension', partial: false, last: [9, 1, 0],
      days: days.map((date, i) => ({ date, position: [i < 4 ? 5 : i + 3, i + 1, 0] })),
    }} />
  </DeferMotionPreference.Provider></ColorSchemeProvider>); });
  expect(renderer.root.findByType(Modal).props.animationType).toBe('none');
  expect(copy()).toEqual(['陈教练写好了后面的训练', '冬季力量期 · 新增 W5、W7、W8、W9 · 7 节',
    'W5', '周三', '30', '周五', '1', '周六', '2', '周一', '4', 'W7', '周三', '13', '还有 W8–W9', '接收计划']);
  expect(renderer.root.findAllByType(View).filter(node => node.props.style?.backgroundColor === '#EDEDED')).toHaveLength(5);
  expect(renderer.root.findAllByType(Text).find(node => node.props.children === 30)?.props.style.color).toBe('#0A0A0C');
});

test('134 traditional Chinese half-week receipt and compact layout for eight sessions', async () => {
  setLocaleOverride('zh-Hant');
  const accept = jest.fn();
  act(() => { renderer = create(<PlanNoticeDialog coach="Sam" accept={accept} dismiss={jest.fn()} notice={{
    id: 'p', name: 'Bench', status: 'current', kind: 'extension', partial: true, last: [5, 7, 8],
    days: Array.from({ length: 8 }, (_, i) => ({ date: '2027-01-0' + (i + 1), position: [5, 7, i + 1] })),
  }} />); });
  expect(copy()).toContain('Bench · W5 新增 8 節');
  expect(renderer.root.findAllByType(View).filter(node => node.props.accessible && node.props.style?.width === (100 / 7) + '%')).toHaveLength(8);
  await press('接收課表');
  expect(accept).toHaveBeenCalledWith('已接收，W5 新增 8 節');
});

test('134 a publication arriving during an open update sheet waits for the next safe entry', async () => {
  const fixture = twoSetNotice('busy-intro');
  fixture.history = [{ student_id: studentId, logged_date: '2026-08-21', logged_at: '2026-08-21T16:00:00Z', plan_day_id: 'earlier', completed: true }];
  servedPlan = { ...servedPlan, date_window: { from: plan.start_date, to: null } };
  await AsyncStorage.setItem(receiptKey('busy-intro'), noticeRecord(w1));
  await openNotices();
  expect(copy()).toContain('What’s new');
  await press('Next');
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let resume!: () => void;
  const delayed = new Promise<void>(resolve => { resume = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/bind-requests/mine') await delayed;
    return original(path, options);
  });
  act(() => { void client.invalidateQueries({ queryKey: bindKeys.mine }); });
  await settle();
  expect(renderer.root.findAllByProps({ accessibilityLabel: 'Page 2 of 5' }).length).toBeGreaterThan(0);
  resume();
  await settle();
  fixture.next = true;
  await reloadPlans();
  expect(copy()).toContain('What’s new');
  expect(copy()).not.toContain('Accept plan');
  await press('Next');
  await press('Next');
  await press('Next');
  await press('Got it');
  await settle();
  expect(copy()).not.toContain('Accept plan');
  startCheckedRest();
  await press('Expand rest timer');
  await press('End');
  await waitForNotice();
  expect(copy()).toContain('Accept plan');
});

test('134R6 missing publication date excludes a plan from this binding', async () => {
  noticeFixture('unpublished');
  servedPlan = { ...servedPlan, published_at: null };
  await openNotices();
  expect(copy()).not.toContain('Accept plan');
  expect(await AsyncStorage.getItem(receiptKey('unpublished'))).toBe(noticeRecord({}));
});

test.each(['server', 'outbox', 'filled'])('134R4 binding-day history includes unchecked edits from %s except system fills', async source => {
  const fixture = noticeFixture(source);
  fixture.binding.responded_at = '2026-08-21T19:00:00Z';
  const day = servedPlan.days[0];
  const ex = day.exercises[0];
  const request = { plan_exercise_id: ex.id, set_index: 0, weight_kg: '80', reps: 5, completed: false, failed: false };
  const log = { ...request, plan_exercise_id: 'other', id: 'local:edited', student_id: studentId, exercise_id: ex.exercise_id,
    logged_date: '2026-08-21', logged_at: '2026-08-21T12:00:00Z', filled_by: source === 'filled' ? 'hold' : null };
  if (source === 'outbox') {
    await AsyncStorage.setItem('training.set-sync.v1.' + studentId, JSON.stringify({ confirmed: {}, pending: [{
      id: 1, stableSetId: 'edited', dayId: day.id, exerciseId: ex.exercise_id, remove: false, status: 'failed', attempts: 1, request, log,
    }] }));
  } else fixture.history = [log];
  await openNotices();
  expect(copy().includes('Accept plan')).toBe(source === 'filled');
  expect(await AsyncStorage.getItem(receiptKey(source))).toBe(noticeRecord(source === 'filled' ? {} : w1, w1));
});

function twoSetNotice(id: string) {
  const fixture = noticeFixture(id);
  const day = servedPlan.days[0];
  const ex = day.exercises[0];
  const sets = [ex.sets[0], { ...ex.sets[0], id: '70000000-0000-4000-8000-000000000002', set_number: 2 }];
  servedPlan = { ...servedPlan, date_window: undefined, days: [{ ...day, exercises: [{ ...ex, sets }] }] };
  return fixture;
}

test.each(['weightText', 'repsText', 'rpeText'])('134R7 editing %s on an existing result does not accept a new cycle', async field => {
  const fixture = twoSetNotice(field);
  const ex = plan.days[0].exercises[0];
  const failed = field === 'rpeText';
  fixture.history = [{ id: 'existing', student_id: studentId, plan_exercise_id: ex.id, exercise_id: ex.exercise_id,
    set_index: 0, weight_kg: '80', reps: 5, completed: !failed, failed, assumed: false,
    logged_date: plan.start_date, logged_at: plan.created_at }];
  await openNotices();
  expect(await AsyncStorage.getItem(receiptKey(field))).toBe(noticeRecord(w1));
  fixture.next = true;
  await reloadPlans();
  const before = noticeRecord(w1, bothCycles);
  expect(await AsyncStorage.getItem(receiptKey(field))).toBe(before);
  const body = renderer.root.findByType(AllDayBody);
  const row = body.props.sheet.exercises[0].rows[0];
  expect(row.status).toBe(failed ? 'failed' : 'complete');
  await act(async () => body.props.onSave({ ...row, [field]: '9' }));
  await settle(); await settle();
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === '/sets/log')).toBe(true);
  expect(await AsyncStorage.getItem(receiptKey(field))).toBe(before);
});

test('134R5 failed set survives outbox drain and restart before handoff without accepting later plans', async () => {
  const fixture = twoSetNotice('restart');
  const key = receiptKey('restart');
  await AsyncStorage.setItem(key, noticeRecord({}, w1));
  fixture.offline = true;
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let disconnected = true;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log' && disconnected) throw new TypeError('Network request failed');
    return request(path, options);
  });
  await openNotices();
  const sync = accountSetSync(studentId);
  const body = renderer.root.findByType(AllDayBody);
  const row = body.props.sheet.exercises[0].rows[0];
  await act(async () => body.props.onSave({ ...row, status: 'failed' }));
  await settle();
  const pending = sync.queue.pending()[0];
  expect(pending.log.failed).toBe(true);
  disconnected = false;
  await act(async () => { await sync.queue.sendNow(pending.dayId, true); });
  await settle();
  expect(sync.queue.pending()).toHaveLength(0);
  expect(sync.queue.snapshot().confirmed[row.stableSetId].log.failed).toBe(true);
  act(() => renderer.unmount());
  sync.stop();
  client.clear();
  fixture.offline = false;
  fixture.next = true;
  fixture.upcoming = { ...fixture.upcoming, published_at: '2099-01-01T00:00:00Z', updated_at: '2099-01-01T00:00:00Z' };
  await openNotices();
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(w1, bothCycles));
  // Leave the in-progress day so the next cycle can be shown safely.
  await press('Next week'); await settle(); await settle();
  expect(copy()).toContain('Next block · W1 · 1 session');
  await press('Accept plan');
  await reloadPlans();
  expect(copy()).not.toContain('Accept plan');
});

test('134R9 a new cycle waits for completed-day video replay to close', async () => {
  const fixture = noticeFixture('replay');
  const day = plan.days[0];
  const ex = day.exercises[0];
  servedPlan = { ...servedPlan, date_window: undefined, days: [{ ...day, completed_at: plan.created_at },
    { ...upcoming.days[0], plan_id: plan.id, week_number: 2 }] };
  fixture.history = [{ id: 'watched', student_id: studentId, plan_exercise_id: ex.id, exercise_id: ex.exercise_id,
    set_index: 0, weight_kg: '80', reps: 5, completed: true, failed: false, assumed: false,
    logged_date: plan.start_date, logged_at: plan.created_at }];
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/videos')) return { videos: [{ id: 'clip', set_log_id: 'watched', created_at: plan.created_at }] } as never;
    return request(path, options);
  });
  await openNotices();
  await press('Previous week'); await settle();
  await expandFirst();
  expect(renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0].sourceLog?.id).toBe('watched');
  expect(jest.mocked(authenticatedRequest).mock.calls.map(([path]) => path)).toContain('/students/' + studentId + '/videos');
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(false);
  expect(renderer.root.findAll(node => !!node.props.onPress).map(node => node.props.accessibilityLabel)).toContain(t('chat.playVideo'));
  await press(t('chat.playVideo'));
  fixture.next = true;
  await reloadPlans();
  const replay = renderer.root.findByType(VideoPlayback);
  expect(copy()).not.toContain('Accept plan');
  await act(async () => replay.props.onClose());
  await settle();
  expect(copy()).toContain('Next block · W1 · 1 session');
});

test('134R7 restarting with an offline edit cannot turn it into a new result', async () => {
  const fixture = twoSetNotice('offline-edit');
  const ex = plan.days[0].exercises[0];
  fixture.history = [{ id: 'existing', student_id: studentId, plan_exercise_id: ex.id, exercise_id: ex.exercise_id,
    set_index: 0, weight_kg: '80', reps: 5, completed: true, failed: false, assumed: false,
    logged_date: plan.start_date, logged_at: plan.created_at }];
  await openNotices();
  fixture.next = true;
  await reloadPlans();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') throw new TypeError('Network request failed');
    return request(path, options);
  });
  const body = renderer.root.findByType(AllDayBody);
  await act(async () => body.props.onSave({ ...body.props.sheet.exercises[0].rows[0], weightText: '95' }));
  await settle();
  const sync = accountSetSync(studentId);
  expect(sync.queue.pending()[0].log.weight_kg).toBe('95');
  act(() => renderer.unmount());
  sync.stop();
  client.clear();
  await openNotices();
  expect(await AsyncStorage.getItem(receiptKey('offline-edit'))).toBe(noticeRecord(w1, bothCycles));
});

test('134R5 a pending result does not acknowledge an unknown cycle on a later restart', async () => {
  const fixture = twoSetNotice('not-yet-seen');
  await openNotices();
  await press('Accept plan');
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') throw new TypeError('Network request failed');
    return request(path, options);
  });
  await press('Complete set 1');
  await settle();
  const sync = accountSetSync(studentId);
  expect(sync.queue.pending()[0].log.completed).toBe(true);
  act(() => renderer.unmount());
  sync.stop();
  client.clear();
  fixture.next = true;
  await openNotices();
  expect(await AsyncStorage.getItem(receiptKey('not-yet-seen'))).toBe(noticeRecord(w1, bothCycles));
});

test('134R7 editing a filled prescription before logs arrive leaves the new cycle unaccepted', async () => {
  const fixture = twoSetNotice('filled-edit');
  const day = servedPlan.days[0];
  const ex = day.exercises[0];
  servedPlan = { ...servedPlan, days: [{ ...day, completed_at: new Date().toISOString(), exercises: [
    { ...ex, sets: ex.sets.map(set => ({ ...set, filled_by: 'hold' })) },
  ] }] };
  await openNotices();
  fixture.next = true;
  await reloadPlans();
  const body = renderer.root.findByType(AllDayBody);
  const row = body.props.sheet.exercises[0].rows[0];
  expect(row.status).toBe('complete');
  await act(async () => body.props.onSave({ ...row, weightText: '95' }));
  await settle(); await settle();
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === '/sets/log')).toBe(true);
  expect(await AsyncStorage.getItem(receiptKey('filled-edit'))).toBe(noticeRecord(w1, bothCycles));
});

test.each(['history', 'history unavailable', 'empty receipt', 'extension'])(
  '134A3 offline training before restart preserves first receipt semantics (%s)', async scenario => {
    const fixture = twoSetNotice(scenario);
    const key = receiptKey(scenario);
    const w2 = { ...upcoming.days[0], plan_id: plan.id, week_number: 2 };
    servedPlan = { ...servedPlan, days: [...servedPlan.days, w2] };
    const accepted = { [plan.id]: [2, 1, 0] };
    const initial = scenario === 'extension' ? noticeRecord(accepted) : scenario === 'empty receipt' ? noticeRecord({}) : null;
    if (initial) await AsyncStorage.setItem(key, initial);
    fixture.offline = true;
    const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      if (path === '/sets/log' && fixture.offline) throw new TypeError('Network request failed');
      if (scenario === 'history unavailable' && path.includes('1970-01-01')) throw new Error('history unavailable');
      return request(path, options);
    });
    await openNotices();
    expect(await AsyncStorage.getItem(key)).toBe(initial);
    const sync = accountSetSync(studentId);
    await press('Complete set 1');
    await settle();
    const pending = sync.queue.pending()[0];
    const t1 = Date.parse(pending.log.logged_at);
    expect(await AsyncStorage.getItem(key)).not.toBeNull();
    if (initial === null) expect(JSON.parse((await AsyncStorage.getItem(key))!)).toEqual({
      received: null, known: {}, trainedBefore: true,
    });
    act(() => renderer.unmount());
    fixture.offline = false;
    await sync.queue.sendNow(pending.dayId, true);
    await settle();
    expect(sync.queue.pending()).toHaveLength(0);
    sync.stop();
    client.clear();

    fixture.history = [pending.log];
    servedPlan = { ...servedPlan, name: 'Strength revised', updated_at: new Date(t1 + 60000).toISOString() };
    if (scenario === 'extension') {
      servedPlan.days = [...servedPlan.days, { ...w2, id: 'week-3', week_number: 3 }];
    }
    await openNotices();
    // Leave the in-progress session so it cannot mask an incorrect notice.
    await press('Next week'); await settle(); await settle();
    expect(copy()).toContain('W2');
    if (scenario === 'extension') expect(copy()).toContain('Alex added more training');
    else if (scenario === 'empty receipt') expect(copy()).toContain('Alex published a new plan');
    else expect(copy()).not.toContain('Accept plan');
    const known = scenario === 'extension' ? { [plan.id]: [3, 1, 0] } : accepted;
    expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(scenario === 'empty receipt' ? {} : accepted, known));
  },
);

function throughWeek(week: number) {
  const day = upcoming.days[0];
  servedPlan = { ...servedPlan, plan_weeks: 6, days: [servedPlan.days[0], ...Array.from({ length: week - 1 }, (_, i) => ({
    ...day, id: day.id.slice(0, -1) + (i + 2), plan_id: plan.id, week_number: i + 2,
  }))] };
}

function disconnectNotice(fixture: ReturnType<typeof noticeFixture>) {
  fixture.offline = true;
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (fixture.offline && path === '/sets/log') throw new TypeError('Network request failed');
    return request(path, options);
  });
}

function restartTraining() {
  act(() => renderer.unmount());
  accountSetSync(studentId).stop();
  client.clear();
  resumePlanNotices('2099-12-31');
}

test('134K1 offline set receives dismissed W5 despite a rename and cold restart', async () => {
  const fixture = twoSetNotice('known-five');
  throughWeek(4);
  await openNotices();
  await press('Accept plan');
  throughWeek(5);
  await reloadPlans();
  expect(copy()).toContain('Alex added more training');
  await press('Close');
  disconnectNotice(fixture);
  await reloadPlans();
  await press('Complete set 1'); await settle();
  expect(accountSetSync(studentId).queue.pending()[0].log.completed).toBe(true);
  const offline = await AsyncStorage.getItem(receiptKey('known-five'));
  servedPlan = { ...servedPlan, name: 'Renamed', updated_at: '2099-01-01T00:00:00Z' };
  restartTraining();
  fixture.offline = false;
  await openNotices();
  await press('Next week'); await settle(); await settle();
  expect(copy()).toContain('W2');
  expect(copy()).not.toContain('Accept plan');
  expect(JSON.parse(offline!)).toEqual({ received: { [plan.id]: [5, 1, 0] }, known: { [plan.id]: [5, 1, 0] }, trainedBefore: false });
});

test('134K2 an unseen cycle published before an offline set still appears on reconnect', async () => {
  const fixture = twoSetNotice('unknown-cycle');
  await openNotices();
  await press('Accept plan');
  disconnectNotice(fixture);
  await reloadPlans();
  fixture.next = true;
  await press('Complete set 1'); await settle();
  expect(accountSetSync(studentId).queue.pending()).toHaveLength(1);
  await press('Expand rest timer');
  await press('End');
  fixture.offline = false;
  await act(async () => { await accountSetSync(studentId).queue.sendNow(plan.days[0].id, true); });
  await settle();
  expect(accountSetSync(studentId).queue.pending()).toHaveLength(0);
  await reloadPlans();
  await press('Next week'); await settle(); await settle();
  expect(copy()).toContain('Next block · 4 weeks');
  expect(JSON.parse((await AsyncStorage.getItem(receiptKey('unknown-cycle')))!)).toEqual({
    received: { [plan.id]: [1, 1, 0] }, known: { [plan.id]: [1, 1, 0], [upcoming.id]: [1, 1, 0] }, trainedBefore: false,
  });
  expect(copy()).toContain('Next block · W1 · 1 session');
});

test('134K4 deleting W5 lowers known and received to W4 before a new W6 extension', async () => {
  twoSetNotice('lower-tail');
  throughWeek(5);
  await openNotices();
  await press('Accept plan');
  throughWeek(4);
  await reloadPlans();
  const state = await AsyncStorage.getItem(receiptKey('lower-tail'));
  throughWeek(6);
  servedPlan = { ...servedPlan, updated_at: '2026-09-02T00:00:00Z', days: servedPlan.days.filter(day => day.week_number !== 5) };
  await reloadPlans();
  expect(copy()).toContain('Strength · Added W6 · 1 session');
  expect(JSON.parse(state!)).toEqual({ received: { [plan.id]: [4, 1, 0] }, known: { [plan.id]: [4, 1, 0] }, trainedBefore: false });
});

test('134K fresh refresh retains the known tail of a skipped accepted cycle', async () => {
  const fixture = twoSetNotice('skip-known');
  fixture.next = true;
  await openNotices();
  await press('Accept plan');
  await reloadPlans();
  const reads = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/plans/' + upcoming.id).length;
  const before = reads();
  throughWeek(2);
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.handoff(studentId) }); });
  await act(async () => { await client.refetchQueries({ queryKey: planKeys.detail(plan.id) }); });
  await settle(); await settle();
  expect(reads()).toBe(before);
  expect(JSON.parse((await AsyncStorage.getItem(receiptKey('skip-known')))!).known).toEqual({
    [plan.id]: [2, 1, 0], [upcoming.id]: [1, 1, 0],
  });
});

test.each(['complete', 'failed'])('134K5 cycling a %s result accepts only a change to failed, never clearing', async status => {
  const fixture = twoSetNotice('cycle-' + status);
  const ex = plan.days[0].exercises[0];
  fixture.history = [{ id: 'existing', student_id: studentId, plan_exercise_id: ex.id, exercise_id: ex.exercise_id,
    set_index: 0, weight_kg: '80', reps: 5, completed: status === 'complete', failed: status === 'failed',
    assumed: false, logged_date: plan.start_date, logged_at: plan.created_at }];
  await openNotices();
  fixture.next = true;
  await reloadPlans();
  const key = receiptKey('cycle-' + status);
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(w1, bothCycles));
  await press(t(status === 'complete' ? 'training.result.markFailed' : 'training.result.clear', [1]));
  await settle(); await settle();
  const row = renderer.root.findByType(AllDayBody).props.sheet.exercises[0].rows[0];
  expect(row.status).toBe(status === 'complete' ? 'failed' : 'pending');
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(status === 'complete' ? bothCycles : w1, bothCycles));
});

test.each(['{', '{"received":false}'])('134F4 invalid notice storage starts fresh (%s)', async raw => {
  const fixture = noticeFixture('invalid-' + raw.length);
  const key = receiptKey(fixture.binding.id);
  await AsyncStorage.setItem(key, raw);
  await openNotices();
  expect(copy()).toContain('Alex published a new plan');
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord({}, w1));
});

test('134K training during a blocked refresh receives W5 immediately and leaves W6 pending', async () => {
  const fixture = twoSetNotice('refreshing');
  throughWeek(4);
  await openNotices();
  await press('Accept plan');
  throughWeek(5);
  await reloadPlans();
  await press('Close');
  throughWeek(6);
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/plan-handoff')) await waiting;
    return request(path, options);
  });
  const key = receiptKey(fixture.binding.id);
  const refresh = client.refetchQueries({ queryKey: planKeys.handoff(studentId) });
  await settle();
  expect(client.isFetching({ queryKey: planKeys.handoff(studentId) })).toBe(1);
  await press('Complete set 1'); await settle();
  const five = { [plan.id]: [5, 1, 0] };
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(five));
  await act(async () => { release(); await refresh; });
  await reloadPlans();
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(five, { [plan.id]: [6, 1, 0] }));
});

test('134F1 back to current training cannot leave the upcoming cycle during finish animation', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  await mount();
  await press('Next week'); await settle();
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.endsWith('/complete')) return { id: 'completion', plan_day_id: upcoming.days[0].id,
      student_id: studentId, source: 'manual', completed_at: new Date().toISOString() } as never;
    return request(path, options);
  });
  await act(async () => renderer.root.findAllByProps({ testID: 'finish-workout' })[0].props.onPress());
  await press('Mark all done');
  await press('Back to current training'); await settle();
  expect(copy()).toContain('Next block · 4 weeks');
});

test.each(['02:00', 'previous noon'])('134F2 a set at %s counts for a 01:00 binding on the same training day', async when => {
  const fixture = noticeFixture('early-binding-' + when);
  fixture.binding.responded_at = new Date(2026, 7, 21, 1).toISOString();
  fixture.history = [{ id: 'early', student_id: studentId, plan_exercise_id: 'elsewhere', set_index: 0,
    weight_kg: '80', reps: 5, completed: true, failed: false, logged_date: '2026-08-20',
    logged_at: (when === '02:00' ? new Date(2026, 7, 21, 2) : new Date(2026, 7, 20, 12)).toISOString() }];
  await openNotices();
  expect(copy()).not.toContain('Accept plan');
  expect(await AsyncStorage.getItem(receiptKey(fixture.binding.id))).toBe(noticeRecord(w1));
});

test.each(['released', 'drained', 'prepared', 'before binding'])(
  '134F3 upgrade counts only a released completion from this binding (%s)', async scenario => {
    const fixture = noticeFixture('gate-' + scenario);
    const day = servedPlan.days[0];
    throughWeek(2);
    const startedAt = scenario === 'before binding' ? '2026-07-10T12:00:00Z' : '2026-09-01T12:00:00Z';
    await AsyncStorage.setItem('training.completion-gate.v1.' + studentId, JSON.stringify({
      [day.id]: { completed: false, released: scenario !== 'prepared', startedAt, body: { fill_remaining: true } },
    }));
    const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      if (!path.endsWith('/complete')) return request(path, options);
      if (scenario !== 'drained') throw new TypeError('Network request failed');
      return { id: 'completion', plan_day_id: day.id, student_id: studentId, source: 'manual', completed_at: startedAt } as never;
    });
    const sync = accountSetSync(studentId);
    await sync.gate.ready;
    await settle();
    expect(sync.gate.pendingDays()).toEqual(scenario === 'prepared' || scenario === 'drained' ? [] : [day.id]);
    await openNotices();
    const trained = scenario === 'released' || scenario === 'drained';
    const known = { [plan.id]: [2, 1, 0] };
    expect(await AsyncStorage.getItem(receiptKey(fixture.binding.id))).toBe(noticeRecord(trained ? known : {}, known));
    expect(copy().includes('Accept plan')).toBe(!trained);
  },
);

test('135 filling a past cycle never completes it again or moves the next plan’s cursor', async () => {
  currentPlanID = upcoming.id;
  const prior = plan.days[0];
  servedPlan = { ...plan, days: [{ ...prior, completed_at: '2026-09-01T12:00:00Z', completion_source: 'manual' }] };
  await mount();
  await press(t('student.trainingWeekStrip.previous')); await settle();
  expect(copy()).toContain('0/1 set done');
  const result = renderer.root.findAllByProps({ testID: 'all-day-result-' + prior.exercises[0].sets[0].id })[0];
  await act(async () => result.props.onPress()); await settle();
  expect(copy()).toContain('Workout completed · 1 set');
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  await press('Back to current training'); await settle();
  expect(copy()).toContain('Next block · 4 weeks');
  expect(renderer.root.findByType(TrainingWeekStrip).props.strip.selectedDay.id).toBe(upcoming.days[0].id);
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path.endsWith('/complete'))).toEqual([]);
});

test.each(['new plan', 'accepted', 'fallback', 'error', 'detail error', 'retry handoff', 'retry detail'])(
  '144 a restored workout waits for the first plan check: %s',
  async outcome => {
    const fixture = noticeFixture('restored-' + outcome);
    fixture.history = [
      { student_id: studentId, logged_date: '2026-07-01', logged_at: '2026-07-01T12:00:00Z', plan_day_id: 'prior', completed: true },
    ];
    fixture.offline = outcome === 'fallback' || outcome === 'error';
    if (outcome === 'accepted') await AsyncStorage.setItem(receiptKey(fixture.binding.id), noticeRecord(w1));
    await saveWorkoutSnapshot(studentId, servedPlan, []);
    const detailPath = '/plans/' + plan.id;
    if (outcome.startsWith('retry')) {
      // Other tabs share the query cache. A failed refetch leaves both old data and an error.
      const detail = outcome === 'retry detail';
      const queryKey = detail ? planKeys.detail(plan.id) : planKeys.handoff(studentId);
      client.setQueryData(queryKey, detail ? servedPlan : await plansRepository.handoff(studentId));
      await client.prefetchQuery({
        queryKey,
        queryFn: async () => {
          throw new Error('prior refresh failed');
        },
      });
    }
    const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
    let resume!: () => void;
    const delayed = new Promise<void>(resolve => {
      resume = resolve;
    });
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      if (outcome === 'retry detail' ? path === detailPath : path.endsWith('/plan-handoff')) await delayed;
      if (outcome === 'error' && path.endsWith('/plans')) throw new Error('offline');
      if (outcome === 'detail error' && path === detailPath) throw new Error('unavailable');
      return request(path, options);
    });
    await openNotices();
    expect(copy()).toContain('Strength · 4 weeks');
    expect(copy().includes('What’s new')).toBe(false);
    resume();
    const planFirst = outcome === 'new plan' || outcome.startsWith('retry');
    await waitForCalendarView(() => copy().includes(planFirst ? 'Accept plan' : 'What’s new'));
    if (planFirst) {
      await press('Accept plan');
      await settle();
      expect(copy()).not.toContain('What’s new');
    }
  },
);

function holdUpdateReceipt(fixture = noticeFixture('late-receipt')) {
  fixture.history = [
    { student_id: studentId, logged_date: '2026-08-21', logged_at: '2026-08-21T16:00:00Z', plan_day_id: 'earlier', completed: true },
  ];
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  let resume!: () => void;
  const delayed = new Promise<void>(resolve => {
    resume = resolve;
  });
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/me/intros') await delayed;
    return original(path, options);
  });
  return resume;
}

test.each(['keyboard', 'rest', 'camera', 'RPE help', 'video recovery'])('144 a late receipt waits for %s to close', async busy => {
  const resume = holdUpdateReceipt(twoSetNotice('blocked-' + busy));
  if (busy === 'RPE help') {
    // Suggested weight fields offer help without first opening the number pad.
    serveCompetitionCatalog();
    const exercise = servedPlan.days[0].exercises[0];
    exercise.sets = exercise.sets.map(set => ({ ...set, load_mode: 'rpe', intensity_mode: 'rpe', target_value: '8', target_rpe: '8' }));
    const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
    jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
      if (path.endsWith('/onboarding')) return { squat_1rm_kg: '150' } as never;
      return original(path, options);
    });
  }
  await AsyncStorage.setItem('video_upload_consent_v1', 'true');
  const listeners = jest.spyOn(Keyboard, 'addListener');
  const keyEvent = (event: string) =>
    act(() => {
      listeners.mock.calls.forEach(([name, fn]) => {
        if (name === event) fn({} as never);
      });
    });
  await openNotices();
  if (busy === 'rest') startCheckedRest();
  else if (busy === 'keyboard') keyEvent('keyboardDidShow');
  else if (busy === 'RPE help') {
    await expandFirst();
    await press(t('training.explainer.rpe.help'));
    expect(copy()).toContain(t('training.explainer.rpe.title'));
  } else if (busy === 'video recovery') {
    const id = plan.days[0].exercises[0].sets[0].id;
    act(() => useVideoUploadStore.setState({ records: { [studentId + ':' + id]: { ...EMPTY_VIDEO_UPLOAD, status: 'failed' } } }));
    const retry = renderer.root.findAll(
      node =>
        node.props.onPress &&
        node.props.accessibilityRole === 'button' &&
        node.findAllByType(Text).some(text => text.props.children === t('student.videoDelivery.retryNow')),
    )[0];
    await act(async () => retry.props.onPress());
    expect(copy()).toContain(t('student.videoDelivery.missingTitle'));
  } else {
    await expandFirst();
    await press(t('student.videoAttachmentV3Controls.copy001'));
    await settle();
    expect(renderer.root.findAllByType(CameraRecorder)).toHaveLength(1);
  }
  resume();
  await settle();
  expect(copy().includes('What’s new')).toBe(false);
  if (busy === 'rest') {
    await press('Expand rest timer');
    await press('End');
  } else if (busy === 'keyboard') keyEvent('keyboardDidHide');
  else if (busy === 'RPE help') await press(t('training.explainer.close'));
  else if (busy === 'video recovery') await press(t('student.videoDelivery.later'));
  else
    act(() => {
      renderer.root.findByType(CameraRecorder).props.onClose();
    });
  await waitForCalendarView(() => copy().includes('What’s new'));
  expect(copy()).toContain('What’s new');
});

test.each(['cancel', 'confirm', 'dismiss'])('144 a native coach alert holds the update until closed by %s', async action => {
  const resume = holdUpdateReceipt();
  await openNotices();
  const dismissed = jest.fn();
  act(() => {
    coachAlert(
      'Remove set?',
      undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => coachAlert('Could not remove set') },
      ],
      { cancelable: true, onDismiss: dismissed },
    );
  });
  const [, , buttons, options] = jest.mocked(Alert.alert).mock.lastCall!;
  expect(options?.cancelable).toBe(true);
  resume();
  await settle();
  expect(copy().includes('What’s new')).toBe(false);
  act(() => {
    if (action === 'dismiss') options?.onDismiss?.();
    else buttons?.[action === 'cancel' ? 0 : 1].onPress?.();
  });
  if (action === 'confirm') {
    const followUp = jest.mocked(Alert.alert).mock.lastCall!;
    expect(followUp[0]).toBe('Could not remove set');
    // A late dismissal from the first dialog must not release its successor.
    act(() => options?.onDismiss?.());
    expect(copy().includes('What’s new')).toBe(false);
    act(() => followUp[2]?.[0].onPress?.());
  }
  expect(dismissed).toHaveBeenCalledTimes(action === 'dismiss' ? 1 : 0);
  await waitForCalendarView(() => copy().includes('What’s new'));
});

test('144 coach alerts pass through unchanged after leaving training', async () => {
  await mount();
  act(() => renderer.unmount());
  coachAlert('No coach yet');
  expect(Alert.alert).toHaveBeenLastCalledWith('No coach yet');
});

async function prepareDateFailure() {
  const resume = holdUpdateReceipt();
  jest.spyOn(plansRepository, 'updateTrainingDates').mockRejectedValue(new Error('offline'));
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, '{"settingsSeen":true}');
  await mountCalendarPlan();
  await settle();
  const dates = weekDatesFor(studentId, client);
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
  await act(async () => {
    await dates.change(servedPlan, [
      { week: 1, day_id: plan.days[0].id, from_date: '2026-09-01', to_date: '2026-09-02', ordinal: 1, coach_date: '2026-09-01' },
    ]);
  });
  return { dates, resume };
}

test('144 a failed date change notice stays above the workout until it expires, then the update opens', async () => {
  const { dates, resume } = await prepareDateFailure();
  await act(async () => dates.flush());
  expect(copy()).toContain(t('weekDates.offline'));
  await act(async () => {
    resume();
    await jest.advanceTimersByTimeAsync(2599);
  });
  expect(copy()).toContain(t('weekDates.offline'));
  expect(copy().includes('What’s new')).toBe(false);
  await act(async () => jest.advanceTimersByTimeAsync(1));
  expect(copy()).not.toContain(t('weekDates.offline'));
  expect(copy()).toContain('What’s new');
});

test('144 a failed date change notice arriving after a slow write preserves the current update page', async () => {
  const { dates, resume } = await prepareDateFailure();
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => {
    release = resolve;
  });
  storage.mockImplementationOnce(async (key, value) => {
    if (key === 'training.week-dates.v1.' + studentId && value === '[]') await blocked;
    await write(key, value);
  });
  let submitted!: Promise<void>;
  await act(async () => {
    resume();
    submitted = dates.flush();
  });
  try {
    expect(copy()).toContain('What’s new');
    await press('Next');
  } finally {
    await act(async () => {
      release();
      await submitted;
    });
  }
  expect(copy()).toContain(t('weekDates.offline'));
  expect(copy().includes('What’s new')).toBe(false);
  await act(async () => jest.advanceTimersByTimeAsync(2600));
  expect(copy()).not.toContain(t('weekDates.offline'));
  expect(copy().includes('What’s new')).toBe(true);
  expect(renderer.root.findAllByProps({ accessibilityLabel: 'Page 2 of 5' }).length).toBeGreaterThan(0);
});

test('144 unfinished pages restart at page one, only Got it acknowledges', async () => {
  const fixture = noticeFixture('history');
  fixture.history = [{ student_id: studentId, logged_date: '2026-08-21', logged_at: '2026-08-21T16:00:00Z', plan_day_id: 'earlier', completed: true }];
  const writes = () => jest.mocked(authenticatedRequest).mock.calls.filter(([path, options]) =>
    path === '/me/intros/student_update_2' && options?.method === 'PUT');
  await openNotices();
  expect(copy()).toContain('What’s new');
  const page = (i: number) => renderer.root.findAllByProps({ accessibilityLabel: `Page ${i} of 5` }).length;
  expect(page(1)).toBeGreaterThan(0);
  await press('Next');
  expect(page(2)).toBeGreaterThan(0);
  expect(writes()).toHaveLength(0);
  act(() => renderer.unmount());
  client.clear();
  await openNotices();
  expect(copy()).not.toContain('What’s new');
  act(() => renderer.unmount());
  client.clear();
  updateLaunch.used = false;
  await openNotices();
  expect(page(1)).toBeGreaterThan(0);
  await press('Next');
  await press('Next');
  expect(page(3)).toBeGreaterThan(0);
  await press('Next');
  expect(page(4)).toBeGreaterThan(0);
  await press('Next');
  expect(page(5)).toBeGreaterThan(0);
  expect(writes()).toHaveLength(0);
  await press('Got it');
  await settle();
  expect(copy()).not.toContain('What’s new');
  expect(writes()).toHaveLength(1);
});

test('144 today’s records alone skip the update', async () => {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
  jest.setSystemTime(new Date(2026, 8, 7, 12));
  const fixture = noticeFixture('today-only');
  fixture.history = [{ student_id: studentId, logged_date: '2026-09-07', logged_at: '2026-09-07T09:00:00Z',
    plan_day_id: 'earlier', completed: true }];
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, '{"settingsSeen":true}');
  await act(async () => { renderer = create(<QueryClientProvider client={client}><TodayWorkoutView /></QueryClientProvider>); });
  const key = 'training.update-notes.v1.' + studentId;
  const title = 'What’s new';
  const deadline = jest.getRealSystemTime() + 2000;
  while (!copy().includes(title) && await AsyncStorage.getItem(key) !== '3' && jest.getRealSystemTime() < deadline) {
    await act(async () => { await new Promise(resolve => setImmediate(resolve)); });
  }
  expect([copy().includes(title), await AsyncStorage.getItem(key)]).toEqual([false, '3']);
});

test('fix1 video recovery during receipt storage waits for the disk id', async () => {
  const { queue } = accountSetSync(studentId);
  await queue.ready;
  const key = 'training.set-sync.v1.' + studentId;
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let start!: () => void;
  const saving = new Promise<void>(resolve => { start = resolve; });
  storage.mockImplementationOnce(write).mockImplementationOnce(async (k, value) => {
    if (k === key && JSON.parse(value).confirmed.video) { start(); await blocked; }
    await write(k, value);
  });
  const exercise = plan.days[0].exercises[0];
  await queue.enqueue({ stableSetId: 'video', dayId: exercise.plan_day_id, exerciseId: exercise.exercise_id,
    loggedDate: '2026-09-07', request: { plan_exercise_id: exercise.id, set_index: 0, weight_kg: '80', reps: 5, completed: true } });
  await saving;
  const recovery = ensureVideoSet(studentId, 'video').then(async id =>
    [id, JSON.parse((await AsyncStorage.getItem(key))!).confirmed.video?.log.id]);
  await new Promise(resolve => setImmediate(resolve));
  release();
  const id = '90000000-0000-4000-8000-000000000000';
  expect(await recovery).toEqual([id, id]);
});

const skipReceipt = {
  id: '80000000-0000-4000-8000-000000000000',
  reason: 'Away',
  status: 'pending' as const,
  requested_at: plan.created_at,
  decided_at: null,
};

test('147 snapshot preserves the skip gate and approval and accepts old or unknown days', async () => {
  const approved = { ...skipReceipt, status: 'approved' as const, decided_at: plan.updated_at };
  const detail = { ...plan, day_skip_enabled: true, days: [{ ...plan.days[0], skip: approved }] };
  await saveWorkoutSnapshot(studentId, detail);
  expect((await readWorkoutSnapshot(studentId))?.plan).toMatchObject({ day_skip_enabled: true, days: [{ skip: approved }] });
  await saveWorkoutSnapshot(studentId, plan);
  expect((await readWorkoutSnapshot(studentId))?.plan).toMatchObject(plan);
  await saveWorkoutSnapshot(studentId, { ...plan, days: [{ ...plan.days[0], skip: { ...approved, status: 'future' as never } }] });
  expect((await readWorkoutSnapshot(studentId))?.plan.days[0]).toMatchObject({ id: plan.days[0].id, skip: null });
});

const skipPath = '/plans/days/' + plan.days[0].id + '/skip-request';
const skipButton = (label: string) => renderer.root.findAll((n) => n.props.onPress && n.props.accessibilityLabel === label)[0];

function skipFixture() {
  const data = noticeFixture('skip');
  servedPlan = { ...servedPlan, day_skip_enabled: true, published_at: null };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const transport = { error: null as Error | null };
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path !== skipPath) return original(path, options);
    if (transport.error) throw transport.error;
    const skip = options?.method === 'DELETE' ? null : skipReceipt;
    servedPlan = { ...servedPlan, days: servedPlan.days.map((day) => (day.id === plan.days[0].id ? { ...day, skip } : day)) };
    return (skip ? { skip } : undefined) as never;
  });
  return { data, transport };
}

test('147 request, withdraw, decline, reapply and restore after approval with gate off', async () => {
  skipFixture();
  await mountCalendarPlan();
  expect(copy()).toContain('Skip this day');
  await press('Skip this day');
  const reason = skipInput;
  await act(async () => reason().props.onChangeText('  \n '));
  expect(skipButton('Send to coach').props.disabled).toBe(true);
  await act(async () => reason().props.onChangeText('🏋'.repeat(201)));
  expect(reason().props.value).toBe('🏋'.repeat(200));
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  await act(async () => renderer.root.findByProps({ testID: 'skip-backdrop' }).props.onPress());
  await press('Send to coach');
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  expect(jest.mocked(authenticatedRequest).mock.calls.find(([path]) => path === skipPath)?.[1]).toMatchObject({
    method: 'POST',
    body: { reason: '🏋'.repeat(200), client_id: expect.stringMatching(/^[0-9a-f-]{36}$/i) },
  });
  expect(copy()).toContain('Waiting for Alex');
  expect(renderer.root.findAll((n) => n.props.accessibilityLabel?.includes('Awaiting approval')).length).toBeGreaterThan(0);
  await press('Withdraw');
  await waitForCalendarView(() => !!skipButton('Skip this day'));
  const decide = async (status: 'declined' | 'approved') => {
    servedPlan = { ...servedPlan, day_skip_enabled: status !== 'approved', days: [{ ...plan.days[0], skip: { ...skipReceipt, status } }] };
    await act(async () => {
      await client.invalidateQueries({ queryKey: planKeys.all });
    });
  };
  expect(copy()).toContain('Request withdrawn');
  await writeReason();
  await press('Send to coach');
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  await decide('declined');
  await waitForCalendarView(() => copy().includes('Make up this day'));
  expect(copy()).toContain('Alex declined the request');
  await press('Skip this day');
  await act(async () => reason().props.onChangeText('Away'));
  await press('Send to coach');
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  await decide('approved');
  await waitForCalendarView(() => !!skipButton('Restore'));
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(false);
  expect(renderer.root.findAll((n) => n.props.accessibilityLabel?.includes('Skipped')).length).toBeGreaterThan(0);
  await press('Restore');
  await waitForCalendarView(() => !skipButton('Restore'));
  expect(copy()).toContain('Day restored');
  expect(skipButton('Skip this day')).toBeUndefined();
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(1);
});

function skipSchedule(hour = 12, minute = 0) {
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame'] });
  jest.setSystemTime(new Date(2026, 11, 30, hour, minute));
  const fixture = skipFixture();
  const missed = { ...plan.days[0], day_of_week: 3 };
  const later = { ...upcoming.days[0], plan_id: plan.id, week_number: 2, day_of_week: 3 };
  const done = { ...missed, completed_at: '2026-12-25T12:00:00Z', exercises: [] };
  servedPlan = {
    ...servedPlan,
    start_date: '2026-12-21',
    end_date: '2027-01-17',
    date_window: undefined,
    days: [
      { ...done, id: '40000000-0000-4000-8000-000000000004', day_of_week: 1 },
      missed,
      { ...done, day_of_week: 5, id: '40000000-0000-4000-8000-000000000002' },
      { ...done, week_number: 2, day_of_week: 1, id: '40000000-0000-4000-8000-000000000003', completed_at: '2026-12-28T12:00:00Z' },
      later,
    ],
  };
  return fixture;
}
const skipInput = () => renderer.root.findAll((n) => n.props.placeholder === 'Write a reason' && n.props.onChangeText)[0];
async function writeReason() {
  await press('Skip this day');
  await act(async () => skipInput().props.onChangeText(' Away '));
}

test('147 on approval move from 23 past completed 25 and 28 to 30, also after cold offline mount', async () => {
  const { data } = skipSchedule();
  await mountCalendarPlan();
  expect(weekCell('2026-12-23').accessibilityState.selected).toBe(true);
  await writeReason();
  await press('Send to coach');
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  expect(weekCell('2026-12-23').accessibilityState.selected).toBe(true);
  servedPlan = {
    ...servedPlan,
    days: servedPlan.days.map((day) => (day.skip ? { ...day, skip: { ...skipReceipt, status: 'approved' } } : day)),
  };
  await act(async () => {
    await client.invalidateQueries({ queryKey: planKeys.all });
  });
  const landed = () =>
    renderer.root.findAll((n) => n.props.testID === 'week-cell-2026-12-30' && n.props.accessibilityState?.selected).length > 0;
  await waitForCalendarView(landed);
  expect(copy()).toContain('D2 skipped');
  expect((await readWorkoutSnapshot(studentId))?.plan.days[1].skip?.status).toBe('approved');
  act(() => renderer.unmount());
  client.clear();
  // BindGate hydrates bindKeys.mine from its accepted offline binding before mounting training.
  client.setQueryData(bindKeys.mine, { bind_request: data.binding });
  jest.mocked(authenticatedRequest).mockRejectedValue(new Error('offline'));
  await mountCalendarPlan();
  await waitForCalendarView(landed);
  await press(t('student.trainingWeekStrip.previous'));
  expect(weekCell('2026-12-23').accessibilityLabel).toContain('Skipped');
  await act(async () => weekCell('2026-12-23').onPress());
  expect(!!skipButton('Restore')).toBe(true);
});

test.each<[number, number, boolean]>([
  [3, 59, false],
  [4, 0, true],
])('147 non-cursor 30th at %i:%i follows the gym day', async (hour, minute, shown) => {
  skipSchedule(hour, minute);
  await mountCalendarPlan();
  await press(t('student.trainingWeekStrip.next'));
  await act(async () => weekCell('2026-12-30').onPress());
  expect(!!skipButton('Skip this day')).toBe(shown);
  await act(async () => weekCell('2026-12-28').onPress());
  expect(skipButton('Skip this day')).toBeUndefined();
});

test('147 future cursor is eligible, pending local writes affect only their own day', async () => {
  skipSchedule();
  servedPlan = { ...servedPlan, days: servedPlan.days.slice(-1).map((day) => ({ ...day, shifted_to_date: '2027-01-01' })) };
  await mountCalendarPlan();
  expect(!!skipButton('Skip this day')).toBe(true);
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/sets/log') throw new TypeError('Network request failed');
    return original(path, options);
  });
  const { queue } = accountSetSync(studentId);
  const write = async (day: PlanDetail['days'][number]) => {
    const exercise = day.exercises[0];
    await act(async () => {
      await queue.enqueue({
        stableSetId: exercise.id,
        dayId: day.id,
        exerciseId: exercise.exercise_id,
        loggedDate: '2026-12-30',
        request: { plan_exercise_id: exercise.id, set_index: 0, weight_kg: '80', reps: 5, completed: true },
      });
    });
  };
  servedPlan = { ...servedPlan, days: [{ ...servedPlan.days[0], skip: skipReceipt }] };
  await act(async () => {
    await client.invalidateQueries({ queryKey: planKeys.all });
  });
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  await write(plan.days[0]);
  expect(!!skipButton('Withdraw')).toBe(true);
  await write(servedPlan.days[0]);
  expect(queue.pending().length).toBeGreaterThan(0);
  expect(skipButton('Withdraw')).toBeUndefined();
  expect(skipButton('Skip this day')).toBeUndefined();
  expect(weekCell('2027-01-01').accessibilityLabel).not.toContain('Awaiting approval');
});

test('147 all approved hands off to next plan', async () => {
  const { data } = skipFixture();
  data.next = true;
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: { ...skipReceipt, status: 'approved' } }] };
  await mountCalendarPlan();
  await waitForCalendarView(() => copy().includes('Next block · 4 weeks'));
  expect(skipButton('Skip this day')).toBeUndefined();
});

test('147 network failure keeps reason and id, cancel resets id, 422 uses chat copy', async () => {
  const { transport } = skipFixture();
  await mountCalendarPlan();
  await writeReason();
  transport.error = new Error('offline');
  await press('Send to coach');
  expect(skipInput().props.value).toBe(' Away ');
  expect(accountSetSync(studentId).queue.pending()).toHaveLength(0);
  transport.error = new ApiError('backend', 'CONTENT_BLOCKED', { code: 'CONTENT_BLOCKED', status: 422 });
  await press('Send to coach');
  expect(copy()).toContain(t('chat.contentBlocked'));
  await press('Cancel');
  await writeReason();
  await press('Send to coach');
  transport.error = null;
  await press('Send to coach');
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  const bodies = jest
    .mocked(authenticatedRequest)
    .mock.calls.filter(([path]) => path === skipPath)
    .map(([, options]) => options?.body);
  expect(bodies).toHaveLength(4);
  expect(bodies[0]).toEqual(bodies[1]);
  expect(bodies[1]).not.toEqual(bodies[2]);
  expect(bodies[2]).toEqual(bodies[3]);
  expect(bodies[3]).toMatchObject({ reason: 'Away' });
});

test.each([
  'DAY_SKIP_DISABLED',
  'PLAN_NOT_ACTIVE',
  'PLAN_DAY_REST',
  'DAY_COMPLETED',
  'DAY_HAS_RECORDS',
  'DAY_NOT_SKIPPABLE',
  'DAY_ALREADY_SKIPPED',
] as const)('147 conflict %s closes the dialog, refreshes detail and shows the plan notice', async (code) => {
  const { transport } = skipFixture();
  await mountCalendarPlan();
  await writeReason();
  transport.error = new ApiError('backend', code, { code, status: 409 });
  jest.mocked(authenticatedRequest).mockClear();
  await press('Send to coach');
  expect(skipInput()).toBeUndefined();
  expect(copy()).toContain(t('daySkip.changed'));
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([path]) => path === '/plans/' + plan.id)).toBe(true);
});

test.each(['missing', 'off', 'unbound', 'paused', 'recorded'] as const)('147 hides the action for %s', async (condition) => {
  const { data } = skipFixture();
  if (condition === 'missing') delete servedPlan.day_skip_enabled;
  if (condition === 'off') servedPlan.day_skip_enabled = false;
  if (condition === 'unbound') data.binding.ended_at = plan.updated_at;
  if (condition === 'paused') servedPlan.status = 'paused';
  if (condition === 'recorded')
    data.history = [
      {
        student_id: studentId,
        logged_at: plan.created_at,
        logged_date: plan.start_date,
        plan_exercise_id: plan.days[0].exercises[0].id,
        is_warmup: true,
        completed: true,
        set_index: 99,
      },
    ];
  await mountCalendarPlan();
  expect(skipButton('Skip this day')).toBeUndefined();
  expect(skipButton('Withdraw')).toBeUndefined();
  expect(skipButton('Restore')).toBeUndefined();
});

test.each(['zh', 'zh-Hant', 'en'] as const)('147 %s dialog, TalkBack names and back before typing', async (locale) => {
  setLocaleOverride(locale);
  skipSchedule();
  await mountCalendarPlan();
  const ask = t('daySkip.ask');
  await press(ask);
  const modal = () => renderer.root.findByType(Modal);
  expect(skipButton(t('updates.cancel')).props.accessibilityRole).toBe('button');
  expect(skipButton(t('daySkip.send')).props.accessibilityRole).toBe('button');
  await act(async () => modal().props.onRequestClose());
  expect(skipButton(t('daySkip.send'))).toBeUndefined();
  await press(ask);
  const reason = renderer.root.findAll((n) => n.props.placeholder === t('daySkip.reason') && n.props.onChangeText)[0];
  await act(async () => reason.props.onChangeText('Away'));
  await press(t('daySkip.send'));
  await waitForCalendarView(() => !!skipButton(t('daySkip.withdraw')));
  expect(weekCell('2026-12-23').accessibilityLabel).toContain(t('daySkip.waiting'));
});

test('147 update 3 alone after upgrading from 2, acknowledged once without stacking the reason dialog', async () => {
  const { data } = skipFixture();
  data.history = [
    { student_id: studentId, logged_date: '2026-08-21', logged_at: '2026-08-21T16:00:00Z', plan_day_id: 'earlier', completed: true },
  ];
  const key = 'training.update-notes.v1.' + studentId;
  await AsyncStorage.setItem(key, '2');
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, '{"settingsSeen":true}');
  await mountCalendarPlan();
  await waitForCalendarView(() => copy().includes('What’s new'));
  expect(copy()).toContain('Ask to skip a missed day');
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  await press('Got it');
  expect(await AsyncStorage.getItem(key)).toBe('3');
  await writeReason();
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  expect(copy()).not.toContain('What’s new');
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/me/intros/student_update_3')).toHaveLength(1);
});

test('149 updates 3 and both 2s together after upgrading from 1, acknowledged once without stacking the reason dialog', async () => {
  const { data } = skipFixture();
  data.history = [
    { student_id: studentId, logged_date: '2026-08-21', logged_at: '2026-08-21T16:00:00Z', plan_day_id: 'earlier', completed: true },
  ];
  const key = 'training.update-notes.v1.' + studentId;
  await AsyncStorage.setItem(key, '1');
  await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + studentId, '{"settingsSeen":true}');
  await mountCalendarPlan();
  await waitForCalendarView(() => copy().includes('What’s new'));
  expect(copy()).toContain('Ask to skip a missed day');
  await press('Next');
  expect(copy()).toContain('Sets to failure: log reps after');
  await press('Next');
  expect(copy()).toContain('Film past 2 minutes');
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  await press('Got it');
  expect(await AsyncStorage.getItem(key)).toBe('3');
  await writeReason();
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  expect(copy()).not.toContain('What’s new');
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === '/me/intros/student_update_3')).toHaveLength(1);
});

test('147 completion today without any set still hides Skip', async () => {
  skipSchedule();
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], completed_at: '2026-12-30T10:00:00Z' }] };
  await mountCalendarPlan();
  expect(skipButton('Skip this day')).toBeUndefined();
});

test('147 offline reopen keeps the pending day, a failed withdrawal never queues or clears it', async () => {
  const { data } = skipFixture();
  await mountCalendarPlan();
  await writeReason();
  await press('Send to coach');
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  expect((await readWorkoutSnapshot(studentId))?.plan.days[0].skip?.status).toBe('pending');
  restartTraining();
  client.setQueryData(bindKeys.mine, { bind_request: data.binding });
  jest.mocked(authenticatedRequest).mockRejectedValue(new ApiError('network', 'offline'));
  await mountCalendarPlan();
  expect(copy()).toContain('Waiting for Alex');
  await press('Withdraw');
  expect(copy()).toContain(t('weekDates.offline'));
  expect(!!skipButton('Withdraw')).toBe(true);
  expect(accountSetSync(studentId).queue.pending()).toHaveLength(0);
});

test.each(['NOT_PLAN_STUDENT', 'CHAT_BIND_REQUIRED'] as const)('147 keeps the text on %s', async (code) => {
  const { transport } = skipFixture();
  transport.error = new ApiError('backend', code, { code, status: 403 });
  await mountCalendarPlan();
  await writeReason();
  await press('Send to coach');
  expect(skipInput().props.value).toBe(' Away ');
  expect(copy()).toContain(t('compliance.failed'));
});

async function refreshSkipPlans() {
  await act(async () => {
    await client.invalidateQueries({ queryKey: planKeys.all });
    await new Promise<void>(resolve => notifyManager.schedule(resolve));
  });
}

const approvedSkip = { ...skipReceipt, status: 'approved' as const, decided_at: plan.updated_at };

test('147R4 approval and restore preserve receipts and a real extension still appears', async () => {
  noticeFixture('approved-tail');
  const key = receiptKey('approved-tail');
  await AsyncStorage.setItem(key, noticeRecord(w1, {}));
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: approvedSkip }] };
  await mountCalendarPlan();
  await waitForReceipt(key, known => !!known[plan.id]);
  expect(await AsyncStorage.getItem(key)).toBe(noticeRecord(w1));
  servedPlan = { ...servedPlan, days: plan.days };
  await refreshSkipPlans();
  expect(copy()).not.toContain('Accept plan');
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: approvedSkip }, { ...plan.days[0], id: 'second', week_number: 2 }] };
  await refreshSkipPlans();
  await waitForCalendarView(() => copy().includes('Alex added more training'));
});

test('147R4 a mixed approved plan does not block the next plan notice', async () => {
  noticeFixture('approved-mixed').next = true;
  servedPlan = { ...servedPlan, days: [...plan.days, { ...plan.days[0], id: 'second', week_number: 2, skip: approvedSkip }] };
  await AsyncStorage.setItem(receiptKey('approved-mixed'), noticeRecord({ [plan.id]: [2, 1, 0] }));
  await mountCalendarPlan();
  await waitForCalendarView(() => copy().includes('Next block · W1 · 1 session'));
});

test('147R1 restore a past all-approved cycle after cold entry into the next plan', async () => {
  const { data } = skipFixture();
  data.next = true;
  servedPlan = { ...servedPlan, day_skip_enabled: false, days: [{ ...plan.days[0], skip: approvedSkip }] };
  await mountCalendarPlan();
  await waitForCalendarView(() => !!renderer.root.findByType(TrainingWeekStrip).props.onPreviousPlan);
  expect(copy()).toContain('Next block · 4 weeks');
  await press(t('student.trainingWeekStrip.previous'));
  await waitForCalendarView(() => !!skipButton('Restore'));
  await press('Restore');
  await waitForCalendarView(() => !skipButton('Restore'));
  expect(servedPlan.days[0].skip).toBeNull();
});

test.each(['ended', 'paused', 'wrong coach'])('147R1 no restore for %s', async condition => {
  const { data } = skipFixture();
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: approvedSkip }] };
  if (condition === 'ended') data.binding.ended_at = plan.updated_at;
  if (condition === 'paused') servedPlan.status = 'paused';
  if (condition === 'wrong coach') data.binding.coach_id = upcoming.id;
  await mountCalendarPlan();
  expect(copy()).toContain('Skipped');
  expect(skipButton('Restore')).toBeUndefined();
});

test('147R1 other writable cycle offers request and withdrawal', async () => {
  const { data } = skipFixture();
  data.next = true;
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/plans/' + upcoming.id) return { ...data.upcoming, day_skip_enabled: true } as never;
    return original(path, options);
  });
  await mountCalendarPlan();
  await press(t('student.trainingWeekStrip.next'));
  await waitForCalendarView(() => copy().includes('Next block · 4 weeks'));
  expect(!!skipButton('Skip this day')).toBe(true);
  data.upcoming.days = [{ ...upcoming.days[0], skip: skipReceipt }];
  await refreshSkipPlans();
  expect(!!skipButton('Withdraw')).toBe(true);
});

test('147R9 approving the last day after browsing back exits the last-day selection', async () => {
  const { data } = skipFixture();
  data.next = true;
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: skipReceipt }] };
  await mountCalendarPlan();
  await press(t('student.trainingWeekStrip.next'));
  await waitForCalendarView(() => copy().includes('Next block · 4 weeks'));
  await press(t('student.trainingWeekStrip.previous'));
  await waitForCalendarView(() => !!skipButton('Withdraw'));
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: approvedSkip }] };
  await refreshSkipPlans();
  await waitForCalendarView(() => copy().includes('Next block · 4 weeks'));
  expect(skipButton('Restore')).toBeUndefined();
});

const oldWarmup = {
  student_id: studentId, logged_at: plan.created_at, logged_date: plan.start_date,
  plan_exercise_id: plan.days[0].exercises[0].id, is_warmup: true, completed: true, set_index: 99,
};

test('147R10 DAY_HAS_RECORDS fetches the other device’s first set before another request', async () => {
  const { data, transport } = skipFixture();
  await mountCalendarPlan();
  await writeReason();
  data.history = [oldWarmup];
  transport.error = new ApiError('backend', 'DAY_HAS_RECORDS', { code: 'DAY_HAS_RECORDS', status: 409 });
  await press('Send to coach');
  await waitForCalendarView(() => !skipButton('Skip this day'));
  expect(skipInput()).toBeUndefined();
});

test('147R5 approval beats a deleted warmup even when refreshing sets fails', async () => {
  const { data } = skipFixture();
  data.history = [oldWarmup];
  await mountCalendarPlan();
  expect(skipButton('Skip this day')).toBeUndefined();
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockClear().mockImplementation(async (path, options) => {
    if (path.includes('/sets?')) throw new Error('unavailable');
    return original(path, options);
  });
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: approvedSkip }] };
  await refreshSkipPlans();
  expect(!!skipButton('Restore')).toBe(true);
  expect(renderer.root.findAllByType(FinishWorkoutButton)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.some(([p]) => p.includes('/sets?'))).toBe(true);
  expect((await readWorkoutSnapshot(studentId))?.logs).toEqual([]);
});

test.each(['approval', 'request', 'withdraw', 'restore'])('147R6 %s persists despite missing sets and catalog', async action => {
  skipFixture();
  const initial = action === 'request' ? null : action === 'restore' ? approvedSkip : skipReceipt;
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: initial }] };
  await saveWorkoutSnapshot(studentId, servedPlan);
  if (action === 'approval') servedPlan = { ...servedPlan, day_skip_enabled: false, days: [{ ...plan.days[0], skip: approvedSkip }] };
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('/sets?') || path === '/exercises' || (servedPlan.days[0].skip !== initial && action !== 'approval' && path === '/plans/' + plan.id)) throw new Error('offline');
    return original(path, options);
  });
  await mountCalendarPlan();
  if (action === 'request') {
    await writeReason();
    await press('Send to coach');
    await waitForCalendarView(() => !!skipButton('Withdraw'));
  } else if (action !== 'approval') {
    await press(action === 'withdraw' ? 'Withdraw' : 'Restore');
    await waitForCalendarView(() => !!skipButton('Skip this day'));
  } else await waitForCalendarView(() => !!skipButton('Restore'));
  const snapshot = await readWorkoutSnapshot(studentId);
  expect(snapshot?.plan.days[0].skip).toEqual(servedPlan.days[0].skip);
  expect(snapshot?.plan.day_skip_enabled).toBe(servedPlan.day_skip_enabled);
});

test.each(['off', 'day', 'cycle'] as const)('147R8 short tab return preserves %s behavior during slow refresh', async mode => {
  const { data } = skipFixture();
  if (mode === 'day') servedPlan = { ...servedPlan, days: [...plan.days, { ...upcoming.days[0], plan_id: plan.id, day_of_week: 2 }] };
  if (mode === 'off') servedPlan = { ...servedPlan, day_skip_enabled: false };
  if (mode === 'cycle') data.next = true;
  await mountCalendarPlan();
  const callbacks = new Set(jest.mocked(useFocusEffect).mock.calls.map(([callback]) => callback));
  const focus = () => { for (const callback of callbacks) callback(); };
  await act(async () => { focus(); });
  await waitForCalendarView(() => client.isFetching({ queryKey: planKeys.all }) === 0);
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockClear().mockImplementation(async (path, options) => {
    if (path === '/plans/' + plan.id) await slow;
    return original(path, options);
  });
  await act(async () => { focus(); });
  const requests = jest.mocked(authenticatedRequest).mock.calls.filter(([p]) => p === '/plans/' + plan.id || p.endsWith('/plan-handoff'));
  if (mode === 'day') await act(async () => weekCell('2026-09-02').onPress());
  if (mode === 'cycle') {
    await press(t('student.trainingWeekStrip.next'));
    await waitForCalendarView(() => copy().includes('Next block · 4 weeks'));
  }
  await act(async () => release());
  await waitForCalendarView(() => client.isFetching({ queryKey: planKeys.all }) === 0);
  expect(requests).toHaveLength(mode === 'off' ? 0 : 1);
  if (mode === 'day') expect(weekCell('2026-09-02').accessibilityState.selected).toBe(true);
  if (mode === 'cycle') expect(copy()).toContain('Next block · 4 weeks');
});

test.each(['range', 'future'])('147R2 failed draft and client_id survive a %s refresh', async scenario => {
  const { transport } = skipFixture();
  const earlier = { ...upcoming.days[0], plan_id: plan.id, day_of_week: 1 };
  const target = { ...plan.days[0], day_of_week: 2 };
  servedPlan = { ...servedPlan, days: [earlier, target] };
  await mountCalendarPlan();
  await act(async () => weekCell('2026-09-02').onPress());
  await writeReason();
  transport.error = new Error('offline');
  await press('Send to coach');
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const original = jest.mocked(authenticatedRequest).getMockImplementation()!;
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path.includes('/sets?')) await slow;
    return original(path, options);
  });
  const existing = servedPlan;
  servedPlan = { ...existing, days: scenario === 'range'
    ? [...existing.days, { ...earlier, week_number: 100, id: 'extension' }]
    : [earlier, { ...target, shifted_to_date: '2099-01-02' }] };
  try {
    await refreshSkipPlans();
    expect(skipInput()?.props.value).toBe(' Away ');
    expect(skipButton('Send to coach').props.disabled).toBe(true);
  } finally { release(); }
  servedPlan = existing;
  await refreshSkipPlans();
  transport.error = null;
  await press('Send to coach');
  const requests = jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === skipPath);
  expect(requests).toHaveLength(2);
  expect(requests[1][1]?.body).toEqual(requests[0][1]?.body);
});

test.each(['camera', 'trim', 'upload', 'recorded', 'last'] as const)('147R3 approval waits for %s and checks the local first set', async mode => {
  await AsyncStorage.setItem('video_upload_consent_v1', 'true');
  skipFixture();
  const first = { ...plan.days[0], skip: skipReceipt };
  const second = { ...upcoming.days[0], plan_id: plan.id, day_of_week: 2 };
  servedPlan = { ...servedPlan, days: mode === 'last' ? [first] : [first, second] };
  await mountCalendarPlan();
  await expandFirst();
  const controls = renderer.root.findByType(VideoAttachmentControls);
  if (mode === 'upload') {
    act(() => useVideoUploadStore.setState({ records: { [studentId + ':' + controls.props.stableSetId]:
      { ...EMPTY_VIDEO_UPLOAD, status: 'uploading', createdAt: 1 } } }));
  } else {
    await press(t('student.videoAttachmentV3Controls.copy001'));
    const camera = renderer.root.findByType(CameraRecorder);
    if (mode === 'trim') {
      jest.spyOn(nativeVideo, 'pickTrainingVideo').mockResolvedValue({ release: jest.fn(), video: {
        uri: 'file:///clip.mp4', width: 720, height: 1280, durationMs: 15000, mimeType: 'video/mp4', fileName: null, codec: null, rotationDegrees: 0,
      } });
      jest.spyOn(trimNative, 'copyTrimSource').mockReturnValue(new Promise(() => {}));
      await act(async () => camera.props.onLibrary());
      expect(renderer.root.findAllByType(VideoTrimView)).toHaveLength(1);
    }
  }
  servedPlan = { ...servedPlan, days: servedPlan.days.map(day => day.id === first.id ? { ...day, skip: approvedSkip } : day) };
  await refreshSkipPlans();
  expect(weekCell('2026-09-01').accessibilityState.selected).toBe(true);
  expect(renderer.root.findAllByType(VideoAttachmentControls)[0] === controls).toBe(true);
  expect(skipButton('Restore')).toBeUndefined();
  if (mode === 'recorded') {
    await act(async () => {
      renderer.root.findByType(CameraRecorder).props.onClose();
      await controls.props.ensureSetLog();
    });
  } else if (mode === 'upload') act(() => useVideoUploadStore.setState({ records: {} }));
  else if (mode === 'trim') await act(async () => renderer.root.findByType(VideoTrimView).props.onOutcome({ type: 'cancelled' }));
  else await act(async () => renderer.root.findByType(CameraRecorder).props.onClose());
  if (mode === 'last') expect(!!skipButton('Restore')).toBe(true);
  else if (mode === 'recorded') {
    expect(weekCell('2026-09-01').accessibilityState.selected).toBe(true);
    expect(skipButton('Restore')).toBeUndefined();
    expect(skipButton('Withdraw')).toBeUndefined();
  } else expect(weekCell('2026-09-02').accessibilityState.selected).toBe(true);
});

async function waitForReceipt(key: string, ready: (record: Record<string, number[]>) => boolean) {
  const deadline = jest.getRealSystemTime() + 3000;
  while (jest.getRealSystemTime() < deadline) {
    const raw = await AsyncStorage.getItem(key);
    if (raw && ready(JSON.parse(raw).known)) return;
    await act(async () => { await new Promise<void>(resolve => setImmediate(resolve)); });
  }
  throw new Error('Plan receipt was not updated');
}

test('147R4 browsing a past plan preserves the all-approved current plan receipt', async () => {
  const fixture = noticeFixture('unselected');
  fixture.next = true;
  const key = receiptKey('unselected');
  const done = { ...plan.days[0], completed_at: plan.updated_at };
  servedPlan = { ...servedPlan, days: [done] };
  await AsyncStorage.setItem(key, noticeRecord(bothCycles));
  await mountCalendarPlan();
  await press(t('student.trainingWeekStrip.previous'));
  await waitForCalendarView(() => copy().includes('Strength · 4 weeks'));
  fixture.upcoming = { ...fixture.upcoming, days: [{ ...upcoming.days[0], skip: approvedSkip }] };
  servedPlan = { ...servedPlan, days: [done, { ...done, week_number: 2, id: 'finished' }] };
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await waitForReceipt(key, known => known[plan.id]?.[0] === 2);
  expect(JSON.parse((await AsyncStorage.getItem(key))!).received[upcoming.id]).toEqual([1, 1, 0]);
});

test('147R3 another day’s upload cannot keep an approved day writable', async () => {
  skipFixture();
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: skipReceipt }] };
  await mountCalendarPlan();
  act(() => useVideoUploadStore.setState({ records: { [studentId + ':other-set']:
    { ...EMPTY_VIDEO_UPLOAD, status: 'uploading', createdAt: 1 } } }));
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: approvedSkip }] };
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.all }); });
  await waitForCalendarView(() => !!skipButton('Restore'));
  expect(renderer.root.findByType(AllDayBody).props.editable).toBe(false);
});

test('147R3 first set saving to disk stays mounted until the local write is visible', async () => {
  skipFixture();
  servedPlan = { ...servedPlan, days: [{ ...plan.days[0], skip: skipReceipt }, { ...upcoming.days[0], plan_id: plan.id, day_of_week: 2 }] };
  await mountCalendarPlan();
  await expandFirst();
  const body = renderer.root.findByType(AllDayBody);
  const row = body.props.sheet.exercises[0].rows[0];
  const storage = jest.mocked(AsyncStorage.setItem);
  const write = storage.getMockImplementation()!;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let saving = false;
  storage.mockImplementation(async (key, value) => {
    if (key === 'training.set-sync.v1.' + studentId && JSON.parse(value).originalWeights?.[row.stableSetId]) {
      saving = true;
      await blocked;
    }
    return write(key, value);
  });
  try {
    await act(async () => body.props.onSave({ ...row, originalWeightText: '80', weightText: '85' }));
    await waitForCalendarView(() => saving);
    servedPlan = { ...servedPlan, days: servedPlan.days.map(day => day.skip ? { ...day, skip: approvedSkip } : day) };
    await refreshSkipPlans();
    expect(renderer.root.findByType(AllDayBody) === body).toBe(true);
    expect(body.props.editable).toBe(true);
  } finally {
    storage.mockImplementation(write);
    await act(async () => release());
  }
  await waitForCalendarView(() => !!body.props.sheet.exercises[0].rows[0].sourceLog);
  expect(weekCell('2026-09-01').accessibilityState.selected).toBe(true);
  expect(skipButton('Withdraw')).toBeUndefined();
  expect(skipButton('Restore')).toBeUndefined();
});

test('150 returning from another plan preserves its last failure set completion without showing its reward here', async () => {
  const request = jest.mocked(authenticatedRequest).getMockImplementation()!;
  const other = { ...upcoming, days: upcoming.days.map(day => ({ ...day, exercises: day.exercises.map(ex => ({
    ...ex, sets: ex.sets.map(set => ({ ...set, set_type: 'failed', target_reps: 1 })),
  })) })) };
  const day = other.days[0];
  jest.mocked(authenticatedRequest).mockImplementation(async (path, options) => {
    if (path === '/plans/' + other.id) return other as never;
    if (path.endsWith('/complete')) return { id: 'completion', plan_day_id: day.id,
      student_id: studentId, source: 'manual', completed_at: new Date().toISOString() } as never;
    return request(path, options);
  });
  await mount();
  await press('Next week'); await settle();
  await expandExercise(day.exercises[0].id);
  await press('Complete set 1'); await settle();
  expect(renderer.root.findByType(NumberPad).props.field).toBe('reps');
  await press('Back to current training'); await settle();
  expect(renderer.root.findAllByType(WorkoutCompletionFlowView)).toHaveLength(0);
  expect(jest.mocked(authenticatedRequest).mock.calls.map(([path]) => path)
    .filter(path => path.endsWith('/complete'))).toEqual([expect.stringContaining(day.id)]);
});
