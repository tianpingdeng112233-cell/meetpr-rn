import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as buildTrack from '@/config/build-track';
import { PrivacyResetContext } from '@/navigation/privacy-reset';
import { UnboundShellContext } from '@/navigation/unbound-shell';
import { AnalyticsEvent } from '@/analytics/types';
import { configure, flushNow, resetAnalyticsForTests, track } from '@/analytics/client';
import { LEGAL_VERSION } from '@/analytics/legal';
import { isPrivacyNoticeConfirmed, persistPrivacyNoticeConfirmation } from '@/analytics/storage';
import publisher from '@/config/publisher.json';
import AboutMeetPRPage from '@/app/profile/about-meetpr';
import { AccountSecuritySection } from '@/features/account/AccountSecuritySection';
import { File } from 'expo-file-system';
import { SelfContext } from '@/features/self-train/context';
import { SelfStore } from '@/features/self-train/store';
import { initial } from '@/features/self-train/sync';
import { demoState } from '@/features/self-train/demo';
import { exercisesRepository } from '@/api/domains/exercises';
import { setsRepository } from '@/api/domains/sets';
import { bodyWeightsRepository } from '@/api/domains/body-weights';
import { bindRepository } from '@/api/domains/bind';
import { onboardingKeys, OnboardingProfileSchema, onboardingRepository, type OnboardingProfile } from '@/api/domains/onboarding';
import { injuryConsent } from '@/features/onboarding/injury-consent';
import { readinessRepository } from '@/api/domains/readiness';
import { useSessionStore } from '@/api/session';
import { ThemeProvider, resolveColors } from '@/design';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { RestTimerSettingsScreen } from '@/features/settings/RestTimerSettingsScreen';
import { writeReminderPreference } from '@/features/settings/storage';
import { TrainingReminderSettingsScreen } from '@/features/settings/TrainingReminderSettingsScreen';
import { setLocaleOverride, t, type Locale } from '@/i18n';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as Application from 'expo-application';
import type { ReactNode } from 'react';
import { Alert, Modal, Platform, StyleSheet, Text, TextInput, ToastAndroid } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ProfileModal } from '../components';
import { MyProfileScreen } from '../MyProfileScreen';
import { ProfileAboutScreen } from '../ProfileAboutScreen';
import { ProfileEditor } from '../ProfileEditor';
import { createEmptyOnboardingForm } from '@/features/onboarding/model';
import { onboardingDraftStorage } from '@/features/onboarding/storage';
import { InjuryConsentSheet } from '../InjuryConsentSheet';
import { ProfileHealthScreen } from '../ProfileHealthScreen';
import { ProfileSettingsScreen } from '../ProfileSettingsScreen';

jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  File: class {
    uri = 'file:///cache/meetpr-training-log-20261217.csv';
    create() {}
    write() {}
  },
}));
jest.mock('expo-application', () => ({ __esModule: true, nativeApplicationVersion: '1.0.0', nativeBuildVersion: '4' }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (...args: unknown[]) => mockPush(...args) }, useRouter: () => ({ push: mockPush, back: mockBack }) }));
jest.mock('@/features/chat/open-coach-chat', () => ({ useOpenCoachChat: () => ({ totalUnread: 0, openCoachChat: jest.fn() }) }));
let renderer: ReactTestRenderer;
let client: QueryClient;
let profile: OnboardingProfile;
const studentId = '10000000-0000-4000-8000-000000000000';
beforeEach(async () => {
  await AsyncStorage.clear();
  await writeReminderPreference(studentId, { enabled: false, weekdays: [1], hour: 20, minute: 0 });
  setLocaleOverride('en');
  mockPush.mockClear();
  profile = OnboardingProfileSchema.parse({ ...Object.fromEntries(Object.keys(OnboardingProfileSchema.shape).map(key => [key, null])), upload_attachment_ids: [], user_id: studentId, created_at: '2026-09-01T00:00:00Z', updated_at: '2026-09-01T00:00:00Z', height_cm: '178', weight_kg: '83.5', squat_1rm_kg: '302.5', bench_1rm_kg: '115', deadlift_1rm_kg: '225', injury_areas: ['knee'], note_to_coach: 'Goal' });
  useSessionStore.setState({ user: { id: studentId, email: 'student@example.test', phone: '', role: 'coached_student', created_at: profile.created_at } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  jest.spyOn(onboardingRepository, 'get').mockImplementation(async () => profile);
  jest.spyOn(readinessRepository, 'get').mockResolvedValue({ checkin: null });
  jest.spyOn(onboardingRepository, 'upsert').mockImplementation(async patch => { profile = { ...profile, ...patch }; return profile; });
  jest.spyOn(bodyWeightsRepository, 'saveToday').mockImplementation(async weight => {
    profile = { ...profile, weight_kg: weight };
    return { record: { recorded_on: '2026-11-08', weight_kg: weight }, current_weight_kg: weight };
  });
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: null });
});
afterEach(() => { act(() => renderer?.unmount()); client.clear(); jest.restoreAllMocks(); setLocaleOverride(null); useSessionStore.setState({ user: null }); });
async function waitForProfile(ready: () => boolean) {
  const deadline = Date.now() + 3000;
  // React Query schedules observer notifications after the fetch settles.
  do {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  } while (!ready() && Date.now() < deadline);
  expect(ready()).toBe(true);
}
async function mount(content: ReactNode) {
  await act(async () => { renderer = create(<QueryClientProvider client={client}><ThemeProvider>{content}</ThemeProvider></QueryClientProvider>); });
  await waitForProfile(() => client.isFetching() === 0 && !texts().includes(t('student.trainingHistoryView.copy021')));
}
const texts = () => renderer.root.findAllByType(Text).map(node => node.props.children);
async function press(label: string) {
  const node = renderer.root.findAll(node => typeof node.props.onPress === 'function').find(node => node.props.accessibilityLabel === label || node.findAllByType(Text).some(text => text.props.children === label));
  expect(node).toBeDefined();
  await act(async () => { node!.props.onPress(); });
}

test('About me preserves two retained rows with historical data and opens each existing editor', async () => {
  Object.assign(profile, { gym_tier: 'professional', equipment_overrides: ['heavy_dumbbells'], muscle_groups_to_strengthen: ['quad'] });
  await mount(<ProfileAboutScreen />);
  const titles = ['Basic information', 'Training background'];
  for (const removed of ['Training environment', 'Muscles to improve', 'heavy_dumbbells']) expect(texts()).not.toContain(removed);
  expect(texts().filter(text => titles.includes(text))).toEqual(titles);
  expect(texts()).toContain('178 cm · 83.50 kg');
  for (const [index, section] of ['basics', 'background'].entries()) {
    await press(titles[index]); expect(renderer.root.findByType(ProfileEditor).props.section).toBe(section);
    await press(t('student.accountSecuritySheets.copy013'));
    expect(renderer.root.findAllByType(ProfileEditor)).toHaveLength(0);
  }
});
test('saving basics updates About me and the mounted home through the shared cache', async () => {
  profile.gender = 'male'; profile.unit_preference = 'kg';
  await mount(<><MyProfileScreen /><ProfileAboutScreen /></>);
  await press('Basic information');
  const field = renderer.root.findAllByType(TextInput).find(node => node.props.placeholder === '83')!;
  act(() => field.props.onChangeText('84'));
  await press(t('student.profileCardsSection.copy013'));
  await waitForProfile(() => texts().filter(text => text === '178 cm · 84.00 kg').length === 2);
  expect(renderer.root.findAllByType(ProfileEditor)).toHaveLength(0);
  expect(texts().filter(text => text === '178 cm · 84.00 kg')).toHaveLength(2);
});
test.each<[Locale, string]>([
  ['zh', '伤病记录'], ['en', 'Injury history'], ['zh-Hant', '傷病記錄'],
])('injury history titles match on the profile home and detail page (%s)', async (locale, title) => {
  setLocaleOverride(locale);
  await mount(<><MyProfileScreen /><ProfileHealthScreen /></>);
  const homeTexts = renderer.root.findByType(MyProfileScreen).findAllByType(Text).map(node => node.props.children);
  const detailTitleTexts = renderer.root.findByType(ProfileHealthScreen).findByType(ProgressPageHeader).findAllByType(Text).map(node => node.props.children);
  expect(homeTexts).toContain(title);
  expect(detailTitleTexts).toContain(title);
});
test.each(['today', 'onboarding', 'empty'])('Health hides recovery summaries and editors even with %s data', async mode => {
  if (mode === 'today') jest.mocked(readinessRepository.get).mockResolvedValue({ checkin: { sleep_quality: 4, mood: 3, stress: 2 } } as never);
  if (mode === 'onboarding') { profile.daily_life_intensity = 3; profile.life_stress = 2; profile.recovery_speed = 4; }
  await mount(<ProfileHealthScreen />);
  expect(texts().filter(text => ['Recovery assessment', 'Injury history'].includes(text))).toEqual(['Injury history']);
  expect(texts()).not.toContain('Sleep 4/5 · Readiness 3/5 · Stress 2/5');
  expect(texts()).not.toContain('Medium Intensity · Low Stress · About 1 day Recovery');
  expect(texts()).not.toContain('Notify coach');
  expect(renderer.root.findByType(ProfileEditor).props.section).toBe('injuries');
});
test('Settings persists appearance and keeps reminders while hiding retired rest preferences', async () => {
  await mount(<ProfileSettingsScreen />);
  await press('Dark');
  expect(renderer.root.findAll(node => node.props.accessibilityState?.selected && typeof node.props.onPress === 'function').some(node => node.findAllByType(Text).some(text => text.props.children === 'Dark'))).toBe(true);
  expect(texts()).not.toContain('Rest between sets'); expect(texts()).toContain('Off');
  await press('Training reminders'); expect(renderer.root.findAllByType(TrainingReminderSettingsScreen)).toHaveLength(1);
  act(() => renderer.root.findByType(TrainingReminderSettingsScreen).props.onClose());
  act(() => renderer.unmount()); await mount(<ProfileSettingsScreen />);
  expect(renderer.root.findAll(node => node.props.accessibilityState?.selected && typeof node.props.onPress === 'function').some(node => node.findAllByType(Text).some(text => text.props.children === 'Dark'))).toBe(true);
});
test('settings shows help and about in order while the profile is unavailable, without a build footer', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.mocked(onboardingRepository.get).mockRejectedValue(new Error('offline'));
  await mount(<ProfileSettingsScreen />);
  const labels = ['Help and about', 'Help and feedback', 'Terms of Service', 'Privacy Policy', 'System permissions', 'About MeetPR', '1.0'];
  expect(texts().filter(text => labels.includes(text))).toEqual(labels);
  expect(texts()).not.toContain('Version 1.0.0 (4)');
  await press('About MeetPR');
  expect(mockPush).toHaveBeenCalledWith('/profile/about-meetpr');
});
test('CN settings opens both disclosure pages below the privacy policy', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  setLocaleOverride('zh');
  await mount(<ProfileSettingsScreen />);
  const labels = texts().filter(text => typeof text === 'string');
  const index = labels.indexOf('隐私政策');
  expect(index).toBeGreaterThan(-1);
  expect(labels.slice(index + 1, index + 4)).toEqual(['已收集个人信息清单', '第三方信息共享清单', '撤回隐私政策同意']);
  await press('已收集个人信息清单');
  await press('第三方信息共享清单');
  expect(mockPush.mock.calls).toEqual([
    [{ pathname: '/web', params: { url: 'https://meetpr.cn/privacy/collection/' } }],
    [{ pathname: '/web', params: { url: 'https://meetpr.cn/privacy/sdk/' } }],
  ]);
});

test.each([false, true])('CN withdrawal stops and erases telemetry only after sign-out confirmation (pending=%s)', async pending => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  setLocaleOverride('zh');
  const reset = jest.fn();
  const logout = jest.spyOn(useSessionStore.getState(), 'logout').mockResolvedValue(undefined);
  // A pending sign-out must not leave the app usable once consent has been erased.
  if (pending) logout.mockImplementation(() => new Promise<void>(() => {}));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const setsKey = 'training.set-sync.v1.' + studentId;
  const sets = JSON.stringify({ confirmed: {}, pending: [{ stableSetId: 'unsynced' }] });
  if (pending) await AsyncStorage.setItem(setsKey, sets);
  await AsyncStorage.setItem('meetpr.legal.accepted_version', LEGAL_VERSION);
  await AsyncStorage.setItem('meetpr.analytics.event_queue[previous]', '[]');
  const fetch = jest.fn<typeof globalThis.fetch>(async () => ({ status: 204 }) as Response);
  await configure({ fetch });
  try {
    await track(AnalyticsEvent.AppOpen, { cold: true });
    await mount(<PrivacyResetContext.Provider value={reset}>
      <UnboundShellContext.Provider value={pending ? { pending: null, openDetails: jest.fn() } : null}>
        <ProfileSettingsScreen />
      </UnboundShellContext.Provider>
    </PrivacyResetContext.Provider>);
    await press('撤回隐私政策同意');
    expect(alert.mock.calls[0][1]).toContain('不会删除');
    expect(logout).not.toHaveBeenCalled();
    await act(async () => alert.mock.calls[0][2]!.find(b => b.style === 'destructive')!.onPress!());
    if (pending) {
      expect(logout).not.toHaveBeenCalled();
      expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBe(LEGAL_VERSION);
      await press(t('student.setSync.logoutNow'));
      expect(await AsyncStorage.getItem(setsKey)).toBe(sets);
    }
    expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBeNull();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    await track(AnalyticsEvent.AppOpen, { cold: false });
    await flushNow();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await AsyncStorage.getAllKeys()).filter(key => key.startsWith('meetpr.analytics.'))).toEqual([]);
  } finally { resetAnalyticsForTests(); }
});

test('CN withdrawal preserves the current failure message without looking up the locale after reset', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  setLocaleOverride('zh');
  const message = t('compliance.withdrawFailed');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  jest.spyOn(useSessionStore.getState(), 'logout').mockRejectedValue(new Error('local sign-out failure'));
  const reset = jest.fn(() => setLocaleOverride('en'));
  await mount(<PrivacyResetContext.Provider value={reset}><ProfileSettingsScreen /></PrivacyResetContext.Provider>);
  await press('撤回隐私政策同意');
  await act(async () => alert.mock.calls[0][2]!.find(b => b.style === 'destructive')!.onPress!());
  expect(reset).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledWith(message, ToastAndroid.LONG);
});

test('CN filing number launches the native browser intent and reports a missing browser', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  const openFiling = jest.fn(async () => false);
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ openFiling });
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  await mount(<AboutMeetPRPage />);
  expect(texts()).toContain(publisher.appRegistration);
  await press(t('compliance.filing'));
  expect(openFiling).toHaveBeenCalledTimes(1);
  expect(mockPush).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(t('compliance.filingFailed'), ToastAndroid.LONG);
});
test('About MeetPR shows the marketing version below the wordmark', async () => {
  setLocaleOverride('zh');
  await mount(<AboutMeetPRPage />);
  expect(texts()).toContain('版本 1.0');
});
test('About MeetPR retains a nonzero patch version', async () => {
  jest.replaceProperty(Application, 'nativeApplicationVersion', '1.0.2');
  await mount(<AboutMeetPRPage />);
  expect(texts()).toContain('Version 1.0.2');
});
test.each(['nativeBuildVersion', 'nativeApplicationVersion'] as const)('main settings hide the version when %s is missing', async field => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.replaceProperty(Application, field, null);
  await mount(<ProfileSettingsScreen />);
  expect(texts().some(text => typeof text === 'string' && text.startsWith('Version '))).toBe(false);
});
test('iOS main settings do not show an Android version row', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  await mount(<ProfileSettingsScreen />);
  expect(texts()).not.toContain('Version 1.0.0 (4)');
});
test('reminders subpage does not show the app version', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await mount(<ProfileSettingsScreen />);
  await press('Training reminders');
  const subpage = renderer.root.findByType(Modal);
  expect(subpage.findAllByType(Text).map(node => node.props.children)).toContain('Training reminders');
  expect(subpage.findAllByType(Text).map(node => node.props.children)).not.toContain('Version 1.0.0 (4)');
});
test.each(['Change password', 'Export training data', 'Delete account'])('Settings opens the unchanged %s modal', async label => {
  await mount(<ProfileSettingsScreen />); await press(label);
  expect(renderer.root.findAllByType(ProfileModal)).toHaveLength(1);
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
});
test('Settings can sign out and clear cached data even when the profile request fails', async () => {
  jest.mocked(onboardingRepository.get).mockRejectedValue(new Error('offline'));
  const logout = jest.spyOn(useSessionStore.getState(), 'logout').mockResolvedValue(undefined);
  const clear = jest.spyOn(client, 'clear');
  await mount(<ProfileSettingsScreen />); await press('Sign out'); expect(clear).toHaveBeenCalled(); expect(logout).toHaveBeenCalledTimes(1);
});

test.each(['Training reminders'])('%s storage failure retains the existing retry behavior', async label => {
  const getItem = jest.spyOn(AsyncStorage, 'getItem');
  const original = getItem.getMockImplementation()!;
  const prefix = label === 'Rest between sets' ? 'meetpr.rest-timer.v2.' : 'meetpr.training-reminder.v1.';
  getItem.mockImplementation((key, ...args) => key.startsWith(prefix) ? Promise.reject(new Error('offline')) : original(key, ...args));
  await mount(<ProfileSettingsScreen />);
  expect(texts()).toContain(t('student.myProfileView.copy002'));
  const before = getItem.mock.calls.filter(([key]) => key.startsWith(prefix)).length;
  getItem.mockImplementation(original);
  await press(label);
  await waitForProfile(() => texts().includes('Off'));
  expect(getItem.mock.calls.filter(([key]) => key.startsWith(prefix)).length).toBe(before + 1);
  expect(renderer.root.findAllByType(RestTimerSettingsScreen)).toHaveLength(0);
  expect(renderer.root.findAllByType(TrainingReminderSettingsScreen)).toHaveLength(0);
});
test.each([ProfileAboutScreen, ProfileHealthScreen])('secondary profile page renders load failure and retries before revealing editors', async Component => {
  jest.mocked(onboardingRepository.get).mockRejectedValueOnce(new Error('offline'));
  await mount(<Component />);
  expect(texts()).toContain(t('student.trainingHistoryView.copy022'));
  await press(t('student.trainingHistoryView.copy023'));
  await waitForProfile(() => !texts().includes(t('student.trainingHistoryView.copy022')));
  expect(texts()).not.toContain(t('student.trainingHistoryView.copy022'));
  await press(t('student.feedbackInboxView.copy005')); expect(mockBack).toHaveBeenCalled();
});


test.each<['en' | 'zh', 'light' | 'dark']>([['en', 'light'], ['en', 'dark'], ['zh', 'light'], ['zh', 'dark']])('identity keeps full decimal values, truncation and theme tokens in %s/%s', async (locale, appearance) => {
  setLocaleOverride(locale);
  await AsyncStorage.setItem('meetpr.appearance', appearance);
  const identity = 'a-very-long-student-identity@example.test';
  useSessionStore.setState(state => ({ user: { ...state.user!, email: identity } }));
  jest.mocked(bindRepository.mine).mockResolvedValue({ bind_request: { status: 'accepted', coach_display_name: 'A very long coach display name' } } as never);
  await mount(<MyProfileScreen />);
  const nodes = renderer.root.findAllByType(Text);
  const name = nodes.find(node => node.props.children === identity)!;
  const coach = nodes.find(node => node.props.children === t('student.rn.profile.coach', ['A very long coach display name']))!;
  expect(name.props.numberOfLines).toBe(1); expect(coach.props.numberOfLines).toBe(1);
  expect(StyleSheet.flatten(name.props.style).color).toBe(resolveColors(appearance).textPrimary);
  const squat = nodes.find(node => node.props.children === '302.5')!;
  expect(squat.props.numberOfLines).toBe(1); expect(squat.props.adjustsFontSizeToFit).toBe(true);
  expect(texts()).toContain(t('student.rn.profile.about'));
  expect(texts()).toContain(t('student.rn.profile.bench'));
});


test.each([
  { Component: ProfileAboutScreen, retained: '178 cm · 83.50 kg' },
  { Component: ProfileHealthScreen, retained: 'Knees' },
  { Component: ProfileSettingsScreen, retained: 'Off' },
])('secondary $Component.name retains cached content and exposes retry after refresh failure', async ({ Component, retained }) => {
  await mount(<Component />);
  expect(texts()).toContain(retained);
  jest.mocked(onboardingRepository.get).mockRejectedValue(new Error('offline'));
  await act(async () => { await client.refetchQueries({ queryKey: ['onboarding'] }); });
  await waitForProfile(() => texts().includes(t('student.trainingHistoryView.copy022')));
  expect(texts()).toContain(retained);
  expect(texts()).toContain(t('student.trainingHistoryView.copy022'));
  if (Component === ProfileHealthScreen) {
    expect(renderer.root.findByType(TextInput).props.editable).toBe(false);
    expect(texts()).not.toContain(t('injury.visible'));
    expect(texts()).not.toContain(t('injury.withdraw'));
  }
  const attempts = jest.mocked(onboardingRepository.get).mock.calls.length;
  await press(t('student.trainingHistoryView.copy023'));
  expect(onboardingRepository.get).toHaveBeenCalledTimes(attempts + 1);
});

test.each<[Locale, string]>([['en', 'Goals and concerns'], ['zh', '目标与顾虑'], ['zh-Hant', '目標與顧慮']])('108-2 goals move into About me and save through the existing note field (%s)', async (locale, title) => {
  setLocaleOverride(locale);
  await mount(<><MyProfileScreen /><ProfileAboutScreen /></>);
  const home = renderer.root.findByType(MyProfileScreen);
  expect(home.findAllByType(Text).map(node => node.props.children)).not.toContain(t('student.rn.profile.note'));
  const about = renderer.root.findByType(ProfileAboutScreen);
  expect(about.findAllByType(Text).map(node => node.props.children)).toContain(title);
  expect(about.findAllByType(Text).map(node => node.props.children)).toContain('Goal');
  await press(title);
  expect(renderer.root.findByType(ProfileEditor).props.section).toBe('note');
  const input = renderer.root.findAllByType(TextInput).find(node => node.props.value === 'Goal')!;
  await act(async () => input.props.onChangeText('Build confidence in my squat'));
  await press(t('student.profileCardsSection.copy013'));
  await waitForProfile(() => texts().includes('Build confidence in my squat'));
  expect(profile.note_to_coach).toBe('Build confidence in my squat');
  expect(texts()).toContain('Build confidence in my squat');
  expect(renderer.root.findAllByType(ProfileEditor)).toHaveLength(0);
});

const explicitGrant = { status: 'granted' as const, granted_at: '2026-12-15T12:00:00Z', notice_version: 'v2.2' };

test('clearing all injuries keeps the grant and withdrawal while the next GET is suspended', async () => {
  const saved = { ...profile, injury_areas: null, injury_notes: null };
  delete saved.injury_consent;
  profile = { ...profile, injury_consent: explicitGrant, injury_notes: 'History' };
  jest.mocked(onboardingRepository.upsert).mockResolvedValue(saved);
  await mount(<ProfileHealthScreen />);
  const get = jest.mocked(onboardingRepository.get).mockClear().mockImplementation(() => new Promise(() => {}));
  await press('Knees');
  act(() => renderer.root.findByType(TextInput).props.onChangeText(''));
  await press('Save');
  await waitForProfile(() => client.isFetching() === 1);
  expect(get).toHaveBeenCalledWith(studentId);
  expect(onboardingRepository.upsert).toHaveBeenCalledWith({ injury_areas: null, injury_notes: null });
  const cached = client.getQueryData<OnboardingProfile>(onboardingKeys.profile(studentId));
  expect(injuryConsent(cached).status).toBe('granted');
  expect(cached).toMatchObject({ injury_consent: explicitGrant, injury_areas: null, injury_notes: null });
  expect(texts()).toContain(t('injury.withdraw'));
  expect(texts()).not.toContain(t('injury.visible'));
});

async function failFirstInjurySave() {
  profile = { ...profile, injury_areas: null, injury_consent: { status: 'none', notice_version: null, granted_at: null } };
  const grant = jest.spyOn(onboardingRepository, 'grantInjuryConsent').mockImplementation(async () => {
    profile = { ...profile, injury_consent: explicitGrant };
  });
  const save = jest.mocked(onboardingRepository.upsert).mockRejectedValueOnce(new Error('offline'));
  await mount(<ProfileHealthScreen />);
  expect(renderer.root.findByType(TextInput).props.editable).toBe(false);
  await press('I agree to MeetPR processing my injury information');
  act(() => renderer.root.findByType(TextInput).props.onChangeText('Shoulder'));
  await press('Save');
  await waitForProfile(() => texts().includes(t('injury.unsaved')) && texts().includes(t('injury.withdraw')));
  return { grant, save };
}

test('first save grants before writing, refetches on partial failure and keeps unsaved notes private in the editor', async () => {
  const { grant, save } = await failFirstInjurySave();
  expect(grant.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  expect(onboardingRepository.get).toHaveBeenCalledTimes(2);
  expect(texts()).toContain(t('injury.unsaved'));
  expect(texts()).not.toContain(t('injury.granted'));
  expect(texts()).not.toContain(t('injury.visible'));
  expect(renderer.root.findByType(TextInput).props.value).toBe('Shoulder');
  await press('Save');
  await waitForProfile(() => texts().includes(t('injury.visible')));
  expect(save).toHaveBeenLastCalledWith({ injury_notes: 'Shoulder', injury_areas: null });
  expect(grant).toHaveBeenCalledTimes(1);
  expect(texts()).toContain(t('injury.visible'));
  expect(texts()).not.toContain(t('injury.unsaved'));
});

test('reopening after a partial save shows consent and withdrawal without promising visibility', async () => {
  await failFirstInjurySave();
  act(() => renderer.unmount());
  client.clear();

  await mount(<ProfileHealthScreen />);
  expect(renderer.root.findByType(TextInput).props.value).toBe('');
  expect(texts()).toContain(t('injury.granted'));
  expect(texts()).toContain(t('injury.withdraw'));
  expect(texts()).not.toContain(t('injury.visible'));
});

test.each(['withdraw', 'reject'] as const)('%s requires confirmation and cancel preserves the record', async reason => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const remove = jest.spyOn(onboardingRepository, 'deleteInjuryConsent').mockImplementation(async () => {
    profile = { ...profile, injury_consent: { status: 'none', granted_at: null, notice_version: null }, injury_areas: [], injury_notes: null };
  });
  profile = { ...profile, injury_notes: 'History', injury_consent: reason === 'withdraw' ? explicitGrant
    : { status: 'pending', granted_at: null, notice_version: null } };
  await mount(<ProfileHealthScreen />);
  const draft = { form: { ...createEmptyOnboardingForm(), injuryNotes: 'Old', injuryAreas: ['knee' as const], noteToCoach: 'Keep' },
    savedAt: '2026-12-15T10:00:00Z', injuryChecked: true, injuryGrantCreated: true };
  await onboardingDraftStorage.write(studentId, draft);
  await onboardingDraftStorage.write('other', draft);
  const label = reason === 'withdraw' ? t('injury.withdraw') : t('injury.reject');
  await press(label);
  const buttons = () => alert.mock.calls.at(-1)![2]!;
  act(() => buttons()[0].onPress?.());
  expect(remove).not.toHaveBeenCalled();
  if (reason === 'reject') {
    expect(texts()).toContain('History');
    expect(renderer.root.findAllByType(TextInput)).toHaveLength(0);
  } else expect(renderer.root.findByType(TextInput).props.value).toBe('History');
  await press(label);
  if (reason === 'withdraw') jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('temporary failure'));
  await act(async () => buttons()[1].onPress?.());
  await waitForProfile(() => renderer.root.findAllByType(TextInput).some(input => input.props.editable === false));
  expect(remove).toHaveBeenCalledWith(reason);
  expect(await onboardingDraftStorage.read(studentId)).toEqual({ ...draft, injuryChecked: false, injuryGrantCreated: false,
    form: { ...draft.form, injuryNotes: '', injuryAreas: [] } });
  expect(await onboardingDraftStorage.read('other')).toEqual(draft);
  expect(renderer.root.findByType(TextInput).props.editable).toBe(false);
  expect(renderer.root.findByType(TextInput).props.value).toBe('');
});

test.each(['DELETE', 'PUT'])('returning home during %s refreshes the injury row without a late toast', async method => {
  profile = { ...profile, injury_consent: explicitGrant };
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const remove = jest.spyOn(onboardingRepository, 'deleteInjuryConsent').mockReturnValue(pending);
  const save = jest.mocked(onboardingRepository.upsert).mockImplementationOnce(async patch => {
    await pending;
    return { ...profile, ...patch };
  });
  await mount(<><MyProfileScreen /><ProfileHealthScreen /></>);
  expect(texts()).toContain('1 injury');
  if (method === 'DELETE') {
    await press(t('injury.withdraw'));
    act(() => alert.mock.calls[0][2]![1].onPress?.());
    expect(remove).toHaveBeenCalledWith('withdraw');
  } else {
    await press('Shoulders');
    await press('Save');
    expect(save).toHaveBeenCalled();
  }
  await act(async () => {
    renderer.update(<QueryClientProvider client={client}><ThemeProvider><MyProfileScreen /></ThemeProvider></QueryClientProvider>);
  });
  expect(renderer.root.findAllByType(ProfileHealthScreen)).toHaveLength(0);
  expect(texts()).toContain('1 injury');
  // Hold the refetch open so it cannot mask a missing cache update.
  jest.mocked(onboardingRepository.get).mockClear().mockImplementationOnce(() => new Promise(() => {}));
  await act(async () => finish());
  await waitForProfile(() => !texts().includes('1 injury'));
  expect(texts()).toContain(method === 'DELETE' ? 'Not provided' : '2 injuries');
  expect(onboardingRepository.get).toHaveBeenCalledTimes(1);
  expect(toast).not.toHaveBeenCalled();
});

test('account switch after consent never sends the previous student’s draft', async () => {
  profile = { ...profile, injury_areas: [], injury_notes: null };
  const grant = jest.spyOn(onboardingRepository, 'grantInjuryConsent').mockImplementation(async () => {
    useSessionStore.setState({ user: null });
  });
  await mount(<ProfileHealthScreen />);
  await press('I agree to MeetPR processing my injury information');
  await press('Save');
  expect(grant).toHaveBeenCalledTimes(1);
  expect(onboardingRepository.upsert).not.toHaveBeenCalled();
});

test.each(['close', 'backdrop'] as const)('pending sheet %s dismisses once per student without rejecting', async method => {
  const remove = jest.spyOn(onboardingRepository, 'deleteInjuryConsent').mockResolvedValue(undefined);
  profile = { ...profile, injury_notes: 'History', injury_consent: { status: 'pending', granted_at: null, notice_version: null } };
  await mount(<InjuryConsentSheet studentId={studentId} />);
  expect(texts()).toContain('Knees · History');
  if (method === 'close') await press('Close');
  else act(() => renderer.root.findAllByProps({ testID: 'injury-backdrop' })[0].props.onPress());
  expect(texts()).not.toContain('Knees · History');
  act(() => renderer.unmount());
  await mount(<InjuryConsentSheet studentId={studentId} />);
  expect(texts()).not.toContain('Knees · History');
  act(() => renderer.unmount());
  const next = '10000000-0000-4000-8000-000000000002';
  profile = { ...profile, user_id: next };
  useSessionStore.setState({ user: { ...useSessionStore.getState().user!, id: next } });
  await mount(<InjuryConsentSheet studentId={next} />);
  expect(texts()).toContain('Knees · History');
  expect(remove).not.toHaveBeenCalled();
});

test('cancel returns to the pending sheet, agree grants without rewriting history and updates the profile row', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  profile = { ...profile, injury_consent: { status: 'pending', granted_at: null, notice_version: null } };
  const grant = jest.spyOn(onboardingRepository, 'grantInjuryConsent').mockImplementation(async () => {
    profile = { ...profile, injury_consent: explicitGrant };
  });
  await mount(<><MyProfileScreen /><InjuryConsentSheet studentId={studentId} /></>);
  expect(texts()).toContain('Pending consent');
  await press(t('injury.sheetReject'));
  act(() => alert.mock.calls[0][2]![0].onPress?.());
  await press('Agree');
  await waitForProfile(() => texts().includes('1 injury'));
  expect(grant).toHaveBeenCalledTimes(1);
  expect(onboardingRepository.upsert).not.toHaveBeenCalled();
  expect(texts()).toContain('1 injury');
  expect(texts()).not.toContain('Pending consent');
});

test('profile cannot replace an unfinished wizard grant until its withdrawal flag is safely released', async () => {
  profile = { ...profile, injury_consent: explicitGrant };
  await onboardingDraftStorage.write(studentId, { form: createEmptyOnboardingForm(),
    savedAt: '2026-12-15T10:00:00Z', injuryChecked: true, injuryGrantCreated: true });
  await mount(<ProfileHealthScreen />);
  const write = jest.spyOn(AsyncStorage, 'setItem');
  const original = write.getMockImplementation()!;
  write.mockImplementation((key, ...args) => key.includes('onboarding.draft') ? Promise.reject(new Error('disk full')) : original(key, ...args));
  act(() => renderer.root.findByType(TextInput).props.onChangeText('New notes'));
  await press('Save');
  expect(onboardingRepository.upsert).not.toHaveBeenCalled();
  expect(renderer.root.findByType(TextInput).props.value).toBe('New notes');
  write.mockImplementation(original);
  await press('Save');
  expect(onboardingRepository.upsert).toHaveBeenCalledWith({ injury_notes: 'New notes', injury_areas: ['knee'] });
  expect((await onboardingDraftStorage.read(studentId))?.injuryGrantCreated).toBe(false);
});

test.each(['unreadable', 'legacy'])('CSV export with %s self training data', async condition => {
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [] });
  jest.spyOn(exercisesRepository, 'list').mockResolvedValue({ exercises: [] });
  const createFile = jest.spyOn(File.prototype, 'create');
  const write = jest.spyOn(File.prototype, 'write');
  const recovered = demoState('regular');
  let retry = false;
  const store = new SelfStore(studentId, {
    read: async () => {
      if (retry) return recovered;
      if (condition === 'unreadable') throw Error('read failed');
      return initial();
    },
    write: async () => {},
  }, undefined, recovered);
  try {
    await store.ready;
    await mount(<SelfContext.Provider value={store}><AccountSecuritySection studentId={studentId} /></SelfContext.Provider>);
    await press(t('student.accountSecuritySheets.copy002'));
    if (condition !== 'legacy') {
      expect(createFile).not.toHaveBeenCalled();
      expect(texts()).toContain(t('student.exportDataSheet.copy001'));
      retry = true;
      await press(t('student.exportDataSheet.copy003'));
    }
    expect(createFile).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledTimes(1);
    expect(String(write.mock.calls[0][0]).includes('\n')).toBe(condition === 'unreadable');
  } finally {
    store.stop();
  }
});

test('CSV export after a damaged file waits for the server copy, then works', async () => {
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [] });
  jest.spyOn(exercisesRepository, 'list').mockResolvedValue({ exercises: [] });
  const createFile = jest.spyOn(File.prototype, 'create');
  const store = new SelfStore(studentId, {
    read: async () => ({ ...demoState('regular'), available: false, damaged: true }),
    write: async () => {},
  });
  const pull = jest.spyOn(store, 'pull').mockRejectedValueOnce(Error('offline')).mockResolvedValue(undefined);
  try {
    await store.ready;
    await mount(<SelfContext.Provider value={store}><AccountSecuritySection studentId={studentId} /></SelfContext.Provider>);
    await press(t('student.accountSecuritySheets.copy002'));
    expect(createFile).not.toHaveBeenCalled();
    await press(t('student.exportDataSheet.copy003'));
    expect(pull).toHaveBeenCalledTimes(2);
    expect(createFile).toHaveBeenCalledTimes(1);
  } finally {
    store.stop();
  }
});

test.each<[Locale, string]>([
  ['zh', 'CSV 文件已保存'], ['zh-Hant', 'CSV 檔案已儲存'], ['en', 'CSV file saved'],
])('CN %s CSV export shows success only after the document is written', async (locale, copy) => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  setLocaleOverride(locale);
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [] });
  jest.spyOn(exercisesRepository, 'list').mockResolvedValue({ exercises: [] });
  const saveCsv = jest.fn(async () => true).mockResolvedValueOnce(false);
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ saveCsv });
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  await mount(<AccountSecuritySection studentId={studentId} />);
  await press(t('student.accountSecuritySheets.copy002'));
  await press(t('compliance.saveCsv'));
  expect(saveCsv).toHaveBeenCalledTimes(1);
  expect(toast).not.toHaveBeenCalled();
  await press(t('compliance.saveCsv'));
  expect(toast).toHaveBeenCalledWith(copy, ToastAndroid.SHORT);
});

test.each([false, true])('CN withdrawal still signs out if analytics keys cannot be listed, retry after restart=%s', async restart => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  const reset = jest.fn();
  const logout = jest.spyOn(useSessionStore.getState(), 'logout').mockResolvedValue(undefined);
  await AsyncStorage.setItem('meetpr.legal.accepted_version', LEGAL_VERSION);
  await AsyncStorage.setItem('meetpr.analytics.event_queue.old', 'pending');
  await mount(<PrivacyResetContext.Provider value={reset}><ProfileSettingsScreen /></PrivacyResetContext.Provider>);
  await press(t('compliance.withdraw'));
  jest.mocked(AsyncStorage.getAllKeys).mockRejectedValueOnce(new Error('unavailable'));
  try {
    await act(async () => alert.mock.calls[0][2]!.find(b => b.style === 'destructive')!.onPress!());
    expect(await isPrivacyNoticeConfirmed()).toBe(false);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith(t('compliance.withdrawFailed'), ToastAndroid.LONG);
    if (restart) resetAnalyticsForTests(); // Lose the in-memory signal but keep the same installation storage.
    await persistPrivacyNoticeConfirmation();
    expect(await AsyncStorage.getItem('meetpr.analytics.event_queue.old')).toBeNull();
    expect(await isPrivacyNoticeConfirmed()).toBe(true);
  } finally { resetAnalyticsForTests(); }
});

test('134 finish reminder defaults on, persists per account and can be restored', async () => {
  const label = 'Remind me about unchecked sets before finishing';
  const toggle = () => renderer.root.findAll(node => node.props.accessibilityLabel === label && node.props.accessibilityRole === 'switch' && node.props.onPress)[0].props;
  await mount(<ProfileSettingsScreen />);
  expect(toggle().accessibilityState.checked).toBe(true);
  await act(async () => toggle().onPress());
  act(() => renderer.unmount());
  await mount(<ProfileSettingsScreen />);
  expect(toggle().accessibilityState.checked).toBe(false);
  const original = useSessionStore.getState().user!;
  await act(async () => useSessionStore.setState({ user: { ...original, id: 'other' } }));
  expect(toggle().accessibilityState.checked).toBe(true);
  await act(async () => useSessionStore.setState({ user: original }));
  expect(toggle().accessibilityState.checked).toBe(false);
  await act(async () => { toggle().onPress(); await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(toggle().accessibilityState.checked).toBe(true);
});
