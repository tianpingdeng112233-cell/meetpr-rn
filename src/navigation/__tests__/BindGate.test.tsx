import { setLocaleOverride, t, type Locale } from '@/i18n';

import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import * as analytics from '@/analytics/client';
import { AnalyticsEvent } from '@/analytics/types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { Alert, AppState, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { useSessionStore } from '@/api/session';
import { ApiError, apiRequest } from '@/api/client';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { onboardingKeys } from '@/api/domains/onboarding';
import { injuryConsent } from '@/features/onboarding/injury-consent';
import { bindKeys } from '@/api/domains/bind';
import { ShellPreview } from '../ShellPreview';
import { bindRepository, onboardingRepository, plansRepository, type BindRequest, type OnboardingProfile } from '@/api/domains';
import * as buildTrack from '@/config/build-track';
import { OnboardingWizard } from '@/features/onboarding/OnboardingWizard';
import { inviteStashStorage } from '@/features/onboarding/storage';
import { plan as makePlan } from '@/domain/plan/test-fixtures';
import { saveWorkoutSnapshot } from '@/features/training/set-sync/workout-snapshot';

import { accountRepository } from '@/api/domains/account';
import { unbindTrainingCoach } from '@/features/onboarding/offline-binding';
import { useUnboundShell } from '../unbound-shell';
import { BindGate } from '../BindGate';

jest.mock('@react-native-async-storage/async-storage', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-async-storage/async-storage/jest/async-storage-mock');
});
jest.mock('@react-native-community/netinfo', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-community/netinfo/jest/netinfo-mock');
});

jest.mock('@/config/build-track', () => ({
  __esModule: true,
  ...jest.requireActual<typeof import('@/config/build-track')>('@/config/build-track'),
  BUILD_TRACK: 'global',
}));

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const STUDENT_ID = '10000000-0000-4000-8000-000000000000';
const completedProfile: OnboardingProfile = {
  user_id: STUDENT_ID, unit_preference: 'kg', gender: 'male', birth_date: '1990-01-02',
  height_cm: '180', weight_kg: '90', training_years: 3, squat_stance: 'high_bar',
  deadlift_style: 'conventional', bench_grip: null, squat_1rm_kg: '180', bench_1rm_kg: '120',
  deadlift_1rm_kg: '220', training_days: ['mon', 'wed', 'fri'], gym_tier: 'home_with_rack',
  equipment_overrides: ['barbell_dumbbell'], daily_life_intensity: 2, life_stress: 3,
  recovery_speed: 4, sleep_hours: 3, muscle_groups_to_strengthen: null, injury_notes: null,
  injury_areas: null, is_competing: false, competition_date: null, target_weight_class: null,
  note_to_coach: null, completed_at: '2026-09-04T10:00:00Z', created_at: '2026-09-04T10:00:00Z',
  updated_at: '2026-09-04T10:00:00Z', upload_attachment_ids: [],
};
const stash = { code: 'XK7MPQ2RVT', displayName: '小明', savedAt: '2026-09-04T10:00:00Z' };
let renderer: ReactTestRenderer;

beforeEach(async () => {
  mockReplace.mockClear();
  setLocaleOverride('en');
  await AsyncStorage.clear();
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: null });
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(null);
  jest.spyOn(onboardingRepository, 'upsert').mockResolvedValue(completedProfile);
  jest.spyOn(plansRepository, 'list').mockResolvedValue({ plans: [] });
  jest.spyOn(plansRepository, 'detail').mockRejectedValue(new Error('Plans unavailable'));
});
afterEach(() => {
  act(() => renderer?.unmount());
  useSessionStore.setState({ user: null });
  jest.restoreAllMocks();
  jest.useRealTimers();
  setLocaleOverride(null);
});

function press(label: string) {
  const button = renderer.root.findAll((node) => typeof node.props.onPress === 'function').find((node) =>
    node.findAllByType(Text).some((text) => text.props.children === label),
  );
  expect(button).toBeDefined();
  button!.props.onPress();
}

function TestTabs() {
  const shell = useUnboundShell();
  return shell ? <Text onPress={shell.openDetails}>{shell.pending ? 'waiting card' : 'invite card'}</Text> : <Text>tabs</Text>;
}

async function openDetails(label = 'invite card') {
  await act(async () => renderer.root.findAllByType(Text).find(node => node.props.children === label)!.props.onPress());
}

async function renderGate(client?: QueryClient) {
  await act(async () => { renderer = create(<BindGate client={client} studentId={STUDENT_ID}><TestTabs /></BindGate>); });
}

test('a stashed invite opens from the shell with code and name, and save-and-exit returns there', async () => {
  useSessionStore.setState({ user: { id: STUDENT_ID, role: 'coached_student', phone: '', created_at: '' } });
  await inviteStashStorage.write(STUDENT_ID, stash);
  await renderGate();
  expect(hasText('invite card')).toBe(true);
  await openDetails();
  expect(codeField().props.value).toBe('XK7M PQ2 RVT');
  expect(renderer.root.findByProps({ placeholder: t('student.enterCodeView.copy002') }).props.value).toBe(stash.displayName);
  expect(hasText(t('student.rn.profile.settings'))).toBe(false);
  await act(async () => press(t('student.bindEnterCodeSubviews.copy005')));
  expect(hasText(t('student.rn.profile.settings'))).toBe(false);
  await act(async () => press(t('student.onboardingWizardView.copy011')));
  expect(hasText('invite card')).toBe(true);
  expect(renderer.root.findAllByType(TextInput)).toHaveLength(0);
});

test('the invite code page has no settings entry', async () => {
  await renderGate();
  await openDetails();
  expect(hasText(t('student.bindEnterCodeSubviews.copy001'))).toBe(true);
  expect(hasText(t('student.rn.profile.settings'))).toBe(false);
});

test('submitting a code for an incomplete profile opens onboarding immediately', async () => {
  await renderGate();
  await openDetails();
  act(() => {
    renderer.root.findByProps({ placeholder: 'XXXXXXXXXX' }).props.onChangeText(stash.code);
    renderer.root.findByProps({ placeholder: t('student.enterCodeView.copy002') }).props.onChangeText(stash.displayName);
  });
  await act(async () => press(t('student.bindEnterCodeSubviews.copy005')));
  expect(renderer.root.findByType(OnboardingWizard).props.visible).toBe(true);
  expect(renderer.root.findAllByProps({ placeholder: 'XXXXXXXXXX' })).toHaveLength(0);
});

test.each(['fresh', 'offline'])('finishing unchecked keeps historical injuries pending while the next GET is suspended (%s wizard read)', async read => {
  useSessionStore.setState({ user: { id: STUDENT_ID, role: 'coached_student', phone: '', created_at: '' } });
  const completed = { ...completedProfile, injury_notes: 'History' };
  const saved = { ...completed, completed_at: null };
  const pending = { status: 'pending' as const, granted_at: null, notice_version: null };
  const get = jest.mocked(onboardingRepository.get).mockResolvedValue({ ...saved, injury_consent: pending });
  jest.mocked(onboardingRepository.upsert).mockResolvedValue(saved);
  jest.spyOn(onboardingRepository, 'complete').mockResolvedValue(completed);
  jest.spyOn(bindRepository, 'create').mockResolvedValue(pendingRequest);
  await inviteStashStorage.write(STUDENT_ID, stash);
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await renderGate(client);
  await openDetails();
  if (read === 'offline') get.mockRejectedValueOnce(new Error('offline'));
  await act(async () => press(t('student.bindEnterCodeSubviews.copy005')));
  const observer = new QueryObserver(client, {
    queryKey: onboardingKeys.profile(STUDENT_ID), queryFn: () => onboardingRepository.get(STUDENT_ID), staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  try {
    get.mockClear().mockImplementation(() => new Promise(() => {}));
    await act(async () => press(t('student.onboardingWizardView.copy013')));
    const { data, isFetching } = observer.getCurrentResult();
    expect(data?.completed_at).toBe(completed.completed_at);
    expect(data?.injury_notes).toBe('History');
    expect(jest.mocked(onboardingRepository.upsert).mock.calls[0][0]).not.toHaveProperty('injury_notes');
    expect(injuryConsent(data).status).toBe('pending');
    expect(data?.injury_consent).toEqual(pending);
    expect(isFetching).toBe(true);
    expect(get).toHaveBeenCalledWith(STUDENT_ID);
  } finally {
    unsubscribe();
    client.clear();
  }
});

test('invalid stashed invite returns to an empty code field with the stashed name', async () => {
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(completedProfile);
  jest.spyOn(bindRepository, 'create').mockRejectedValue(new ApiError('backend', 'INVITE_CODE_INVALID', { code: 'INVITE_CODE_INVALID' }));
  await inviteStashStorage.write(STUDENT_ID, stash);
  await renderGate();
  await openDetails();
  expect(renderer.root.findByProps({ placeholder: 'XXXXXXXXXX' }).props.value).toBe('');
  expect(renderer.root.findByProps({ placeholder: t('student.enterCodeView.copy002') }).props.value).toBe(stash.displayName);
  expect(await inviteStashStorage.read(STUDENT_ID)).toBeNull();
  expect(renderer.root.findAllByType(TextInput)).toHaveLength(2);
});

test.each([
  ['invalid invite', new ApiError('backend', 'INVITE_CODE_INVALID', { code: 'INVITE_CODE_INVALID' })],
  ['network failure', new Error('offline')],
])('%s clears the submitted code while prefilling the submitted name', async (_kind, error) => {
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(completedProfile);
  jest.spyOn(bindRepository, 'create').mockRejectedValue(error);
  await renderGate();
  await openDetails();
  act(() => {
    renderer.root.findAllByType(TextInput)[0].props.onChangeText(stash.code);
    renderer.root.findAllByType(TextInput)[1].props.onChangeText(` ${stash.displayName} `);
  });
  await act(async () => press(t('student.bindEnterCodeSubviews.copy005')));
  expect(renderer.root.findByProps({ placeholder: 'XXXXXXXXXX' }).props.value).toBe('');
  expect(renderer.root.findByProps({ placeholder: t('student.enterCodeView.copy002') }).props.value).toBe(stash.displayName);
});

const codeField = () => renderer.root.findByProps({ placeholder: 'XXXXXXXXXX' });
const hasText = (value: string) => renderer.root.findAllByType(Text).some((node) => node.props.children === value);

test('pasting a whole invite message into the code field keeps the code (spec 093)', async () => {
  await renderGate();
  await openDetails();
  act(() => codeField().props.onChangeText('点这个链接安装 App：https://app.meetpr.cn/i/XK7MPQ2RVT\n或输入：XK7M PQ2 RVT'));
  expect(codeField().props.value).toBe('XK7M PQ2 RVT');
});

test('Global track has no paste button', async () => {
  await renderGate();
  await openDetails();
  expect(hasText(t('student.inviteCode.paste'))).toBe(false);
});

test('CN has no paste button and extracts an invite from system-pasted text', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  const read = jest.spyOn(Clipboard, 'getStringAsync');
  await renderGate();
  await openDetails();
  expect(hasText(t('student.inviteCode.paste'))).toBe(false);
  act(() => codeField().props.onChangeText('安装：https://app.meetpr.cn/i/XK7MPQ2RVT —— 王教练'));
  expect(codeField().props.value).toBe('XK7M PQ2 RVT');
  expect(read).not.toHaveBeenCalled();
});

const newStudent = { binding_plan_count: 0, has_settled_day: false, first_plan: null };
const pendingRequest: BindRequest = {
  id: '10000000-0000-4000-8000-000000000001', student_id: STUDENT_ID,
  coach_id: '10000000-0000-4000-8000-000000000002', coach_display_name: 'Alex',
  status: 'pending', submitted_at: '2026-10-26T10:00:00Z', responded_at: null,
  expired_at: '2026-11-02T10:00:00Z', invite_code_id: null, skip_evaluation: true, skip_reason: null, ended_at: null,
};
test('foreground pending page polls at 30 seconds, accepted opens welcome, Continue persists across remount', async () => {
  jest.useFakeTimers();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  const track = jest.spyOn(analytics, 'track');
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: pendingRequest });
  jest.spyOn(plansRepository, 'list').mockResolvedValue({ plans: [] });
  await renderGate();
  mine.mockResolvedValue({ bind_request: { ...pendingRequest, status: 'accepted', responded_at: '2026-10-26T10:01:00Z', first_run: newStudent } });
  await act(async () => { await jest.advanceTimersByTimeAsync(29_999); });
  expect(hasText("You're in")).toBe(false);
  await act(async () => { await jest.advanceTimersByTimeAsync(1); });
  expect(hasText("You're now training with Alex")).toBe(true);
  expect(hasText('tabs')).toBe(false);
  expect(hasText('Remind me when my plan is ready')).toBe(false);
  await act(async () => press('Continue'));
  expect(track).toHaveBeenCalledWith(AnalyticsEvent.BindWelcomeViewed);
  expect(track).toHaveBeenCalledWith(AnalyticsEvent.BindWelcomeContinue);
  expect(mockReplace).toHaveBeenCalledWith('/(student)/training');
  expect(hasText('tabs')).toBe(true);
  act(() => renderer.unmount());
  await renderGate();
  expect(hasText('tabs')).toBe(true);
});

test('pending polling stops in background, refreshes on foreground, survives a transient failure and stops on unmount', async () => {
  jest.useFakeTimers();
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' });
  let change: (state: 'active' | 'background') => void = () => {};
  const remove = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => { change = listener; return { remove }; });
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: pendingRequest });
  await renderGate();
  act(() => change('background'));
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
  expect(mine).toHaveBeenCalledTimes(1);
  await act(async () => change('active'));
  expect(mine).toHaveBeenCalledTimes(2);
  mine.mockRejectedValueOnce(new Error('offline'));
  await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
  expect(hasText('waiting card')).toBe(true);
  await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
  expect(mine).toHaveBeenCalledTimes(4);
  act(() => renderer.unmount());
  await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
  expect(mine).toHaveBeenCalledTimes(4);
  expect(remove).toHaveBeenCalled();
});

test.each([
  ['zh', '王磊', '你现在是王磊教练的学员了'],
  ['zh', '王教练', '你现在是王教练的学员了'],
  ['zh', null, '你现在是教练的学员了'],
  ['zh-Hant', '王教練', '你現在是王教練的學員了'],
  ['en', null, "You're now training with your coach"],
] as [Locale, string | null, string][])('already delivered first plan welcomes in %s with coach %s', async (locale, name, title) => {
  setLocaleOverride(locale);
  const accepted = { ...pendingRequest, status: 'accepted' as const, responded_at: '2026-09-01T00:00:00Z', coach_display_name: name, first_run: { ...newStudent, binding_plan_count: 1, first_plan: { id: '30000000-0000-4000-8000-000000000000', published_at: '2026-09-02T00:00:00Z', plan_weeks: 4, day_count: 12, has_settled_day: false } } };
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: accepted });
  await renderGate();
  expect(hasText(title)).toBe(true);
  expect(hasText('tabs')).toBe(false);
});
test('completed-plan students skip welcome without reading plans and persist a binding terminal marker', async () => {
  const accepted = { ...pendingRequest, status: 'accepted' as const, first_run: {
    binding_plan_count: 1, has_settled_day: true,
    first_plan: { id: '30000000-0000-4000-8000-000000000000', published_at: '2026-09-02T00:00:00Z', plan_weeks: 4, day_count: 12, has_settled_day: true },
  } };
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: accepted });
  // The student list is empty because the coach marked the plan completed.
  await renderGate();
  expect(hasText('tabs')).toBe(true);
  expect(await AsyncStorage.getItem(`onboarding.welcomeSeen.${STUDENT_ID}.${accepted.id}`)).toBe('true');
  expect(plansRepository.list).not.toHaveBeenCalled();
  expect(plansRepository.detail).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  mine.mockResolvedValue({ bind_request: { ...accepted, first_run: newStudent } });
  await renderGate();
  expect(hasText('tabs')).toBe(true);
  act(() => renderer.unmount());
  mine.mockResolvedValue({ bind_request: { ...accepted, id: '10000000-0000-4000-8000-000000000099', first_run: newStudent } });
  await renderGate();
  expect(hasText("You're now training with Alex")).toBe(true);
  expect(plansRepository.list).not.toHaveBeenCalled();
  expect(plansRepository.detail).not.toHaveBeenCalled();
});

test.each([undefined, null])('first_run %s keeps existing access unmarked and can welcome after the backend supplies it', async first_run => {
  const accepted = { ...pendingRequest, status: 'accepted' as const, first_run };
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: accepted });
  await renderGate();
  expect(hasText('tabs')).toBe(true);
  expect(hasText("You're in")).toBe(false);
  expect(await AsyncStorage.getItem(`onboarding.welcomeSeen.${STUDENT_ID}.${accepted.id}`)).toBeNull();
  expect(plansRepository.list).not.toHaveBeenCalled();
  expect(plansRepository.detail).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  mine.mockResolvedValue({ bind_request: { ...accepted, first_run: newStudent } });
  await renderGate();
  expect(hasText("You're now training with Alex")).toBe(true);
  expect(plansRepository.list).not.toHaveBeenCalled();
  expect(plansRepository.detail).not.toHaveBeenCalled();
});

test('failed terminal storage does not block an accepted settled student', async () => {
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: {
    ...pendingRequest, status: 'accepted', first_run: { ...newStudent, binding_plan_count: 1, has_settled_day: true },
  } });
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk unavailable'));
  await renderGate();
  expect(hasText('tabs')).toBe(true);
});


test.each<[Locale, string | null, string, string]>([
  ['zh', null, '等待教练接收', '基础资料'],
  ['zh', '   ', '等待教练接收', '基础资料'],
  ['zh', ' 王教练 ', '等待王教练接收', '基础资料'],
  ['zh', '王磊', '等待教练 王磊 接收', '基础资料'],
  ['zh-Hant', null, '等待教練接收', '基礎資料'],
  ['zh-Hant', '王教練', '等待王教練接收', '基礎資料'],
  ['zh-Hant', '王磊', '等待教練 王磊 接收', '基礎資料'],
  ['en', null, 'Waiting for your coach to accept', 'Basic profile'],
  ['en', 'Coach Alex', 'Waiting for Coach Alex to accept', 'Basic profile'],
  ['en', 'coach Alex', 'Waiting for coach Alex to accept', 'Basic profile'],
  ['en', 'Alex', 'Waiting for coach Alex to accept', 'Basic profile'],
  ['en', 'Coachman', 'Waiting for coach Coachman to accept', 'Basic profile'],
])('pending page formats %s coach %j and basic profile', async (locale, coachName, subtitle, basicProfile) => {
  setLocaleOverride(locale);
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: { ...pendingRequest, coach_display_name: coachName } });
  jest.mocked(onboardingRepository.get).mockResolvedValue(completedProfile);
  await renderGate();
  await openDetails('waiting card');
  expect(hasText(subtitle)).toBe(true);
  expect(hasText(basicProfile)).toBe(true);
  expect(hasText(t('student.rn.profile.settings'))).toBe(false);
  expect(hasText('Complete onboarding profile')).toBe(false);
  const scroll = renderer.root.findByType(ScrollView);
  expect(scroll.findAllByType(Text).some(node => node.props.children === t('student.pendingBindView.copy001'))).toBe(true);
  expect(scroll.findAllByType(Text).some(node => node.props.children === t('student.bindGateView.copy006'))).toBe(false);
  const header = renderer.root.findAllByType(View).find(node => node.props.testID === 'pending-bind-header')!;
  expect(header).toBeDefined();
  expect(StyleSheet.flatten(header.props.style)).toMatchObject({ flexShrink: 0 });
  expect(StyleSheet.flatten(header.props.style).position).not.toBe('absolute');
});


test('self-unbind returns to the training shell once and preserves the local marker on restart', async () => {
  const client = new QueryClient();
  const accepted = { ...pendingRequest, status: 'accepted' as const };
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: accepted });
  await renderGate(client);
  jest.spyOn(accountRepository, 'unbind').mockResolvedValue(undefined);
  await act(async () => {
    client.setQueryData(bindKeys.mine, await unbindTrainingCoach(STUDENT_ID, accepted.id, () => true));
  });
  expect(hasText('invite card')).toBe(true);
  expect(mockReplace).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(student)/training');
  act(() => renderer.unmount());
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: { ...accepted, status: 'cancelled', ended_at: '2026-12-11T10:00:00Z' } });
  await renderGate();
  expect(hasText('invite card')).toBe(true);
  await openDetails();
  expect(renderer.root.findAllByType(Text).some(node => String(node.props.children).includes('has unlinked you'))).toBe(false);
  client.clear();
});

test.each<[string, boolean]>([
  ['NO_ACTIVE_BINDING', false], ['NO_ACTIVE_BINDING', true],
  ['BINDING_CHANGED', false], ['BINDING_CHANGED', true],
])('unbind conflict %s reconciles the gate and cold start (previous lost receipt: %s)', async (code, lostReceipt) => {
  const accepted = { ...pendingRequest, status: 'accepted' as const, coach_display_name: 'Alex' };
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: accepted });
  const client = new QueryClient();
  await renderGate(client);
  expect(hasText('tabs')).toBe(true);
  const post = jest.spyOn(accountRepository, 'unbind');
  if (lostReceipt) {
    post.mockRejectedValueOnce(new ApiError('network', 'receipt lost'));
    await expect(unbindTrainingCoach(STUDENT_ID, accepted.id, () => true)).rejects.toThrow('receipt lost');
  }
  jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: false, status: 409, text: async () => JSON.stringify({ error: code }),
  } as Response);
  post.mockImplementation(bindingId => apiRequest('/student/unbind', { method: 'POST', body: { expected_binding_id: bindingId } }));
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: {
    ...accepted, status: 'cancelled', ended_at: '2026-11-30T11:00:00Z',
  } });
  await act(async () => { client.setQueryData(bindKeys.mine, await unbindTrainingCoach(STUDENT_ID, accepted.id, () => true)); });
  const expectGate = async () => {
    expect(hasText('invite card')).toBe(true);
    await openDetails();
    expect(codeField()).toBeDefined();
    const notice = t('student.bindGateViewModel.unlinkedNamed', ['Alex']);
    expect(renderer.root.findAllByType(Text).some(node => String(node.props.children).includes(notice))).toBe(!lostReceipt);
  };
  await expectGate();
  act(() => renderer.unmount());
  await renderGate();
  await expectGate();
  client.clear();
});

test.each([false, true])('offline training with a saved workout survives cold start (failed unbind: %s)', async failedUnbind => {
  const accepted = { ...pendingRequest, status: 'accepted' as const };
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: accepted });
  jest.mocked(onboardingRepository.get).mockResolvedValue(completedProfile);
  await saveWorkoutSnapshot(STUDENT_ID, makePlan([], {
    id: '30000000-0000-4000-8000-000000000000', trainee_id: STUDENT_ID,
  }));
  await renderGate();
  expect(hasText('tabs')).toBe(true);
  act(() => renderer.unmount());
  jest.mocked(bindRepository.mine).mockRejectedValue(new ApiError('network', 'offline'));
  jest.mocked(onboardingRepository.get).mockRejectedValue(new ApiError('network', 'offline'));
  if (failedUnbind) {
    jest.spyOn(accountRepository, 'unbind').mockRejectedValue(new ApiError('network', 'offline'));
    await expect(unbindTrainingCoach(STUDENT_ID, accepted.id, () => true)).rejects.toThrow('offline');
  }
  await renderGate();
  expect(hasText('tabs')).toBe(true);
});


test.each(['no-workout', 'other-account', 'revoked', 'unauthorized', 'server-error', 'http-protocol-error'])(
  'offline training cannot bypass %s', async scenario => {
    const accepted = { ...pendingRequest, status: 'accepted' as const };
    jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: accepted });
    await saveWorkoutSnapshot(STUDENT_ID, makePlan([], {
      id: '30000000-0000-4000-8000-000000000000', trainee_id: STUDENT_ID,
    }));
    await renderGate();
    expect(hasText('tabs')).toBe(true);
    act(() => renderer.unmount());
    if (scenario === 'no-workout') await saveWorkoutSnapshot(STUDENT_ID, null);
    if (scenario === 'revoked' || scenario === 'unauthorized') {
      if (scenario === 'revoked') jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: null });
      else jest.mocked(bindRepository.mine).mockRejectedValue(new ApiError('backend', 'Unauthorized', { status: 401 }));
      await renderGate();
      expect(hasText('tabs')).toBe(false);
      act(() => renderer.unmount());
    }
    jest.mocked(bindRepository.mine).mockRejectedValue(scenario === 'server-error'
      ? new ApiError('server', 'Unavailable', { status: 500 })
      : scenario === 'http-protocol-error' ? new ApiError('network', 'Invalid response', { status: 200 })
        : new ApiError('network', 'offline'));
    jest.mocked(onboardingRepository.get).mockRejectedValue(new ApiError('network', 'offline'));
    await act(async () => {
      renderer = create(<BindGate studentId={scenario === 'other-account'
        ? '20000000-0000-4000-8000-000000000000' : STUDENT_ID}><TestTabs /></BindGate>);
    });
    expect(hasText('tabs')).toBe(false);
  },
);


test('unbound first-run with a stash keeps retry state when profile transport fails', async () => {
  await inviteStashStorage.write(STUDENT_ID, stash);
  jest.mocked(onboardingRepository.get).mockRejectedValue(new ApiError('network', 'offline'));
  await renderGate();
  expect(hasText(t('student.bindGateView.copy002'))).toBe(true);
  expect(hasText('tabs')).toBe(false);
});

describe.each<[Locale, string, string]>([
  ['zh', '绑定教练', '等待Alex确认'],
  ['en', 'Connect with a coach', 'Waiting for Alex to confirm'],
  ['zh-Hant', '繫結教練', '等待Alex確認'],
])('unbound previews in %s', (locale, label, waiting) => {
  test.each(['training', 'chat', 'history', 'e1rm', 'intensity'] as const)('the %s preview renders from the local seed and returns from invite details', async page => {
    setLocaleOverride(locale);
    await act(async () => { renderer = create(<BindGate studentId={STUDENT_ID}><ShellPreview page={page} /></BindGate>); });
    expect(hasText(t('shell.example'))).toBe(true);
    expect(hasText(t(`shell.${page}`))).toBe(true);
    expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain(label);
    await act(async () => press(label));
    expect(codeField()).toBeDefined();
    await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
    expect(hasText(label)).toBe(true);
    expect(renderer.root.findAllByType(TextInput)).toHaveLength(0);
  });

  test('a pending request replaces the button with a card that opens waiting details', async () => {
    setLocaleOverride(locale);
    jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: pendingRequest });
    await act(async () => { renderer = create(<BindGate studentId={STUDENT_ID}><ShellPreview page="training" /></BindGate>); });
    expect(hasText(label)).toBe(false);
    await act(async () => press(waiting));
    expect(hasText(t('student.pendingBindView.copy001'))).toBe(true);
  });
});

test('a completed profile can submit, leave and reopen pending details, then cancel back to the shell', async () => {
  jest.mocked(onboardingRepository.get).mockResolvedValue(completedProfile);
  jest.spyOn(bindRepository, 'create').mockResolvedValue(pendingRequest);
  const cancel = jest.spyOn(bindRepository, 'cancel').mockResolvedValue(undefined);
  const confirm = jest.spyOn(Alert, 'alert');
  await renderGate();
  await openDetails();
  act(() => {
    codeField().props.onChangeText(stash.code);
    renderer.root.findByProps({ placeholder: t('student.enterCodeView.copy002') }).props.onChangeText(stash.displayName);
  });
  await act(async () => press(t('student.bindEnterCodeSubviews.copy005')));
  expect(hasText('waiting card')).toBe(true);
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
  await openDetails('waiting card');
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  expect(hasText('waiting card')).toBe(true);
  await openDetails('waiting card');
  act(() => press(t('student.pendingBindView.copy004')));
  await act(async () => confirm.mock.lastCall?.[2]?.[1]?.onPress?.());
  expect(cancel).toHaveBeenCalledWith(pendingRequest.id);
  expect(hasText('invite card')).toBe(true);
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
});

test('a live revocation immediately clears the offline grant and preserves the coach notice', async () => {
  const client = new QueryClient();
  const mine = jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: { ...pendingRequest, status: 'accepted' } });
  await act(async () => { renderer = create(<BindGate client={client} studentId={STUDENT_ID}><TestTabs /></BindGate>); });
  expect(hasText('tabs')).toBe(true);
  mine.mockRejectedValue(new ApiError('network', 'offline'));
  jest.mocked(onboardingRepository.get).mockRejectedValue(new ApiError('network', 'offline'));
  await act(async () => { client.setQueryData(bindKeys.mine, { bind_request: { ...pendingRequest, status: 'cancelled', ended_at: '2026-12-06T10:00:00Z' } }); });
  expect(hasText('invite card')).toBe(true);
  expect(await AsyncStorage.getItem(`meetpr.bind.offline.v1.${STUDENT_ID}`)).toBeNull();
  await openDetails();
  expect(hasText('Alex has unlinked you\nYour training history is kept. Enter an invite code to link again.')).toBe(true);
  expect(mine).toHaveBeenCalledTimes(1);
  client.clear();
});

test('141 unbound demo retains a separate training preview with a pending sample day', async () => {
  const previous = process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY;
  process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY = 'unbound';
  try {
    await act(async () => { renderer = create(<BindGate studentId={STUDENT_ID}><ShellPreview page="training" /></BindGate>); });
    expect(hasText(t('shell.example'))).toBe(true);
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY;
    else process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY = previous;
  }
});
