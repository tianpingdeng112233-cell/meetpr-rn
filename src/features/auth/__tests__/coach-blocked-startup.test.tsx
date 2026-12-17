import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import type { PropsWithChildren } from 'react';
import { AccessibilityInfo, Alert, AppState, Platform, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AnalyticsEvent, ANALYTICS_ANON_ID_KEY, ANALYTICS_QUEUE_KEY, flushNow, isPrivacyNoticeConfirmed, persistPrivacyNoticeConfirmation, resetAnalyticsForTests, track } from '@/analytics';
import { LEGAL_VERSION } from '@/analytics/legal';
import { CoachAppBlockedError, resetSessionForTests, useSessionStore } from '@/api/session';
import { setSession } from '@/api/token-store';
import RootLayout from '@/app/_layout';
import MockLoginRoute from '@/app/login';
import * as buildTrack from '@/config/build-track';
import { ANDROID_RELEASE_URL } from '@/features/updates/android-update';
import { setLocaleOverride } from '@/i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { values.set(key, value); },
    deleteItemAsync: async (key: string) => { values.delete(key); },
  };
});
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('@/config/build-track', () => ({ BUILD_TRACK: 'china', DEFAULT_API_BASE_URL: 'https://api.example.test' }));
jest.mock('expo-application', () => ({ applicationId: 'com.meetpr.app', nativeBuildVersion: '21' }));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('expo-router', () => {
  const childrenOnly = ({ children }: PropsWithChildren) => children;
  // Mount the actual login route only when RootNavigator enables its screen.
  const Stack = Object.assign(childrenOnly, {
    Protected: ({ guard, children }: PropsWithChildren<{ guard: boolean }>) => guard ? children : null,
    Screen: ({ name }: { name: string }) => name === 'login' ? <MockLoginRoute /> : null,
  });
  return {
    Stack,
    DarkTheme: { colors: {} },
    DefaultTheme: { colors: {} },
    ThemeProvider: childrenOnly,
    useLocalSearchParams: () => ({}),
    useRouter: () => ({}),
  };
});

const release = {
  schemaVersion: 1,
  packageName: 'com.meetpr.app',
  versionCode: 21,
  versionName: '0.1.1',
  releaseNotes: '更新',
  downloadUrl: 'https://dl.meetpr.cn/android/releases/21/meetpr-cn.apk',
};
const originalAppState = AppState.currentState;
let tree: ReactTestRenderer;

beforeEach(async () => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, 'OS', 'android');
  AppState.currentState = 'active';
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    const json = async () => {
      if (url === ANDROID_RELEASE_URL) return release;
      if (String(url).endsWith('/events/config')) return { enabled: true, sample_rate: 1 };
      return { min_build: 1 };
    };
    return { status: 200, ok: true, json } as Response;
  });
  setLocaleOverride('zh');
  resetSessionForTests();
  await AsyncStorage.clear();
  await setSession('cached-access', 'cached-refresh', {
    id: '00000000-0000-4000-8000-000000000001', role: 'coach', phone: null, created_at: '2026-07-19T12:00:00Z',
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  resetAnalyticsForTests();
  setLocaleOverride(null);
  AppState.currentState = originalAppState;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function expectBlockedLogin() {
  const session = useSessionStore.getState();
  expect(session).toMatchObject({ status: 'anonymous', bootstrapped: true, user: null });
  expect(session.authenticationError).toBeInstanceOf(CoachAppBlockedError);
  const login = tree.root.findByType(MockLoginRoute);
  expect(login.findByProps({ accessibilityRole: 'alert' }).props.children).toBe('教练账号不能登录 App');
  const link = login.findByProps({ accessibilityRole: 'link', accessibilityLabel: '注册学员账号' });
  expect(link.findByType(Text).props.children).toBe('注册学员账号');
}

const splash = () => tree.root.findAllByProps({ testID: 'launch-splash' });
const agree = () => tree.root.findAllByProps({ accessibilityRole: 'button', accessibilityLabel: '同意并继续' });

async function finishSplash() {
  await act(async () => { tree = create(<RootLayout />); });
  expect(splash().length).toBeGreaterThan(0);
  expectBlockedLogin();
  await act(async () => { await jest.advanceTimersByTimeAsync(1300); });
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(splash()).toHaveLength(0);
}

test('a blocked coach sees first-launch consent before the blocked login', async () => {
  await act(async () => { tree = create(<RootLayout />); });
  expect(tree.root.findAllByType(MockLoginRoute)).toHaveLength(0);
  expect(globalThis.fetch).not.toHaveBeenCalled();
  await act(async () => tree.root.findAllByProps({ accessibilityRole: 'button', accessibilityLabel: '同意' })[0].props.onPress());
  await act(async () => { await jest.advanceTimersByTimeAsync(1700); });
  expect(await isPrivacyNoticeConfirmed()).toBe(true);
  expect(tree.root.findByProps({ accessibilityRole: 'checkbox' }).props.accessibilityState.checked).toBe(false);
  expect(agree()).toHaveLength(0);
  expect(Alert.alert).not.toHaveBeenCalled();
  expect(globalThis.fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/events$/), expect.objectContaining({ method: 'POST' }));
  expectBlockedLogin();
});

test('finishing the Global launch animation keeps the blocked login when privacy was already accepted', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'global');
  await persistPrivacyNoticeConfirmation();
  await finishSplash();
  expect(agree()).toHaveLength(0);
  expectBlockedLogin();
});

test('dismissing an Android update and remounting the root in the same process keep the blocked login', async () => {
  jest.replaceProperty(Application, 'nativeBuildVersion', '20');
  await persistPrivacyNoticeConfirmation();
  await finishSplash();
  const alert = jest.mocked(Alert.alert);
  expect(alert).toHaveBeenCalledTimes(1);
  const [title, , buttons] = alert.mock.calls[0];
  expect(title).toBe('发现新版本 0.1.1');
  const later = buttons?.find(button => button.text === '稍后再说');
  expect(later?.onPress).toEqual(expect.any(Function));
  await act(async () => { later!.onPress!(); });
  expectBlockedLogin();

  // A root remount calls bootstrap again after the cached credentials were cleared.
  act(() => tree.unmount());
  await finishSplash();
  expectBlockedLogin();
});


test.each([null, '2026-12-12', '2026-12-14'])('a restored student with acceptance %s cannot collect until confirming this policy', async previous => {
  const student = {
    id: '00000000-0000-4000-8000-000000000002', role: 'self_train_student', phone: null, created_at: '2026-07-19T12:00:00Z',
  };
  await setSession('cached-access', 'cached-refresh', student);
  if (previous) await AsyncStorage.setItem('meetpr.legal.accepted_version', previous);
  const events: { name: string; props: { cold: boolean } }[] = [];
  jest.mocked(globalThis.fetch).mockImplementation(async (url, request) => {
    if (String(url).endsWith('/auth/refresh')) {
      return { status: 200, ok: true, text: async () => JSON.stringify({ accessToken:'new-access', refreshToken:'new-refresh' }) } as Response;
    }
    const upload = String(url).endsWith('/events');
    if (upload) events.push(...JSON.parse(String(request?.body)).events);
    return { ok: true, status: upload ? 204 : 200, json: async () => ({enabled:true, sample_rate:1}) } as Response;
  });
  await act(async () => { tree = create(<RootLayout />); });
  await act(async () => { await jest.advanceTimersByTimeAsync(1300); });
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(splash()).toHaveLength(0);
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(useSessionStore.getState().bootstrapped).toBe(false);
  const titles = () => tree.root.findAllByType(Text).filter(node => node.props.children === '隐私政策已更新');
  expect(titles()).toHaveLength(1);
  const firstButton = agree()[0];
  await act(async () => { tree.update(<RootLayout />); });
  expect(titles()).toHaveLength(1);
  expect(agree()[0]).toBe(firstButton);
  await track(AnalyticsEvent.AppOpen, {cold:true});
  await flushNow();
  expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBe(previous);
  expect((await AsyncStorage.getAllKeys()).filter(key =>
    key.startsWith(ANALYTICS_QUEUE_KEY) || key.startsWith(ANALYTICS_ANON_ID_KEY))).toEqual([]);
  expect(jest.mocked(globalThis.fetch).mock.calls.map(([url]) => String(url)).filter(url => url.includes('/events'))).toEqual([]);
  await act(async () => { await agree()[0].props.onPress(); });
  expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', user: student });
  expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBe(LEGAL_VERSION);
  await track(AnalyticsEvent.AppOpen, {cold:false});
  await flushNow();
  expect(events).toEqual([expect.objectContaining({name:'app_open', props:{cold:false}})]);
  expect(agree()).toHaveLength(0);
  await act(async () => { tree.update(<RootLayout />); });
  expect(agree()).toHaveLength(0);

  // Cold start with only the persisted session and consent carried over.
  act(() => tree.unmount());
  resetSessionForTests();
  resetAnalyticsForTests();
  await act(async () => { tree = create(<RootLayout />); });
  await act(async () => { await jest.advanceTimersByTimeAsync(1300); });
  await act(async () => { await jest.advanceTimersByTimeAsync(400); });
  expect(useSessionStore.getState()).toMatchObject({ status: 'authenticated', user: student });
  expect(splash()).toHaveLength(0);
  expect(agree()).toHaveLength(0);
  expect(events).toEqual([
    expect.objectContaining({ name: 'app_open', props: { cold: false } }),
    expect.objectContaining({ name: 'app_open', props: { cold: true } }),
  ]);
});
