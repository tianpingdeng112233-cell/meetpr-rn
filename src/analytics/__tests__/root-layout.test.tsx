import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import {
  configure,
  isPrivacyNoticeConfirmed,
  track,
} from '@/analytics';
import { useContext as mockUseContext } from 'react';
import { PrivacyResetContext as mockPrivacyResetContext } from '@/navigation/privacy-reset';
import { LEGAL_VERSION } from '../legal';
import * as buildTrack from '@/config/build-track';
import * as api from '@/api/client';
import * as tokens from '@/api/token-store';
import NetInfo from '@react-native-community/netinfo';
import { WebView } from 'react-native-webview';
import LoginRoute from '@/app/login';
import * as coachApp from '@/config/coach-app';
import { Redirect, Stack } from 'expo-router';
import Index from '@/app/index';
import { MeetPRMark } from '@/design/MeetPRMark';
import { colors, typography } from '@/design/tokens';
import { setLocaleOverride, t } from '@/i18n';
import { AppButton } from '@/design/AppButton';
import { Alert, AppState, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { AndroidUpdateSession } from '@/features/updates/AndroidUpdateSession';
import * as updates from '@/features/updates/android-update';
import * as minimum from '@/features/updates/minimum-version';
import RootLayout from '@/app/_layout';
import { useSessionStore } from '@/api/session';

let mockResetConsent: () => void;
const mockPlaySplash = jest.fn();
const mockCleanGallery = jest.fn(async () => {});
jest.mock('@/features/training/video-upload/training-video-module', () => ({
  trainingVideoTrim: () => ({ cleanGalleryOrphans: mockCleanGallery }),
}));
jest.mock('react-native-webview', () => ({ WebView: () => null }));
jest.mock('@/features/auth/google-oauth', () => ({ useGoogleOAuth: () => jest.fn() }));
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('@/features/notifications/PlanNotificationSession', () => ({ PlanNotificationSession: () => null }));
jest.mock('@/analytics', () => {
  // Jest hoists this factory before React imports are initialized.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    AnalyticsEvent: { AppOpen: 'app_open' },
    configure: jest.fn(),
    flushNow: jest.fn(),
    isPrivacyNoticeConfirmed: jest.fn(),
    PrivacyNoticeSheet: (props: { visible: boolean; onConfirmed?: () => void }) =>
      React.createElement('privacy-notice-sheet', { ...props, testID: 'privacy-notice-sheet' },
        React.createElement(jest.requireActual<typeof import('../PrivacyNoticeSheet')>('../PrivacyNoticeSheet').PrivacyNoticeSheet, props)),
    track: jest.fn(),
  };
});
jest.mock('@/api/session', () => {
  const bootstrap = jest.fn();
  const state = {
    bootstrap,
    authenticationError: null,
    bootstrapped: true,
    status: 'anonymous',
    user: null,
  };
  return {
    CoachAppBlockedError: class extends Error {},
    useSessionStore: Object.assign((selector: (value: typeof state) => unknown) => selector(state), {
      getState: () => state,
      subscribe: () => () => {},
    }),
  };
});
jest.mock('expo-router', () => {
  // Jest hoists this factory before React imports are initialized.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const Stack = ({ children }: { children: React.ReactNode }) =>
    React.createElement('stack', null, children);
  function Screen() {
    return null;
  }
  function Protected({ children }: { children: React.ReactNode }) {
    return children;
  }
  function ThemeProvider({ children }: { children: React.ReactNode }) {
    return children;
  }
  Stack.Screen = Screen;
  Stack.Protected = Protected;
  return {
    useLocalSearchParams: () => ({}),
    useRouter: () => ({ navigate: jest.fn() }),
    DarkTheme: { colors: {} },
    DefaultTheme: { colors: {} },
    Stack,
    Redirect: () => null,
    ThemeProvider,
  };
});
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
// Stand-in splash: leaves as soon as the first screen is ready (timing is covered in LaunchSplash.test).
jest.mock('@/features/launch/LaunchSplash', () => {
  // Jest hoists this factory before React imports are initialized.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    LaunchSplash: ({ ready, onGone }: { ready: boolean; onGone: () => void }) => {
      React.useEffect(() => { mockPlaySplash(); }, []);
      React.useEffect(() => { if (ready) onGone(); }, [ready, onGone]);
      return React.createElement('launch-splash', { testID: 'launch-splash' });
    },
  };
});
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn(), hideAsync: jest.fn() }));
jest.mock('expo-status-bar', () => ({
  StatusBar: () => { mockResetConsent = mockUseContext(mockPrivacyResetContext); return null; },
}));

const mockedConfigure = jest.mocked(configure);
const mockedIsPrivacyNoticeConfirmed = jest.mocked(isPrivacyNoticeConfirmed);
const mockedTrack = jest.mocked(track);

beforeEach(async () => {
  await AsyncStorage.clear();
  mockedIsPrivacyNoticeConfirmed.mockImplementation(
    jest.requireActual<typeof import('../storage')>('../storage').isPrivacyNoticeConfirmed,
  );
  mockedConfigure.mockResolvedValue({ anonId: 'test', privacyNoticeConfirmed: false, enabled: true });
  mockedTrack.mockResolvedValue();
});

afterEach(() => {
  useSessionStore.getState().status = 'anonymous';
  jest.clearAllMocks();
});

test('the privacy sheet is not blocked by a pending analytics config request', async () => {
  useSessionStore.getState().status = 'authenticated';
  let resolveConfigure:
    | ((value: Awaited<ReturnType<typeof configure>>) => void)
    | undefined;
  mockedConfigure.mockReturnValue(
    new Promise((resolve) => {
      resolveConfigure = resolve;
    }),
  );
  mockedIsPrivacyNoticeConfirmed.mockResolvedValue(false);
  mockedTrack.mockResolvedValue();
  let renderer: ReactTestRenderer | undefined;

  await act(async () => {
    renderer = create(<RootLayout />);
    await Promise.resolve();
  });

  const sheet = renderer?.root.find(
    (node) => node.props.testID === 'privacy-notice-sheet',
  );
  expect(sheet?.props.visible).toBe(true);
  expect(mockedTrack).not.toHaveBeenCalled();

  await act(async () => {
    resolveConfigure?.({
      anonId: 'anon-id',
      privacyNoticeConfirmed: false,
      enabled: true,
    });
    await Promise.resolve();
    renderer?.unmount();
  });
});

test('a delayed cold start never moves from a restored account to another account', async () => {
  const session = useSessionStore.getState();
  session.status = 'authenticated';
  session.user = { id: 'first', role: 'self_train_student', created_at: '', phone: null };
  let release!: (result: Awaited<ReturnType<typeof configure>>) => void;
  mockedConfigure.mockReturnValueOnce(new Promise(resolve => { release = resolve; }));
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<RootLayout />); });
    session.user = { ...session.user, id: 'second' };
    await act(async () => {
      release({ anonId: 'anon', privacyNoticeConfirmed: true, enabled: true });
    });
    expect(mockedTrack).not.toHaveBeenCalled();
  } finally {
    session.user = null;
    act(() => renderer?.unmount());
  }
});

test('the launch splash covers startup until the first screen is ready', async () => {
  const session = useSessionStore.getState() as unknown as { bootstrapped: boolean };
  const splash = () => renderer.root.findAll(node => node.props.testID === 'launch-splash');
  const sheet = () => renderer.root.findByProps({ testID: 'privacy-notice-sheet' });
  let renderer!: ReactTestRenderer;
  session.bootstrapped = false;
  try {
    await act(async () => { renderer = create(<RootLayout />); });
    // Session restore still running: splash up, the consent sheet waits behind it.
    expect(splash()).toHaveLength(1);
    expect(sheet().props.visible).toBe(false);

    expect(mockedIsPrivacyNoticeConfirmed).not.toHaveBeenCalled();
    expect(mockedConfigure).not.toHaveBeenCalled();
    useSessionStore.getState().status = 'authenticated';
    session.bootstrapped = true;
    await act(async () => { renderer.update(<RootLayout />); });
    expect(splash()).toHaveLength(0);
    expect(sheet().props.visible).toBe(true);
  } finally {
    session.bootstrapped = true;
    act(() => renderer?.unmount());
  }
});

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// CN26 upgrade fixtures use the actual policy dates independently of the runtime constant.
test.each([
  ['fresh install', false, null, null, false],
  ['signed out, previous policy version', false, null, '2026-12-01', false],
  ['signed out, policy v2.2', false, null, '2026-12-12', false],
  ['signed out, previous candidate', false, null, '2026-12-14', false],
  ['signed out, current version', false, null, LEGAL_VERSION, false],
  ['missing confirmation', true, null, null, true],
  ['legacy confirmation', true, 'true', null, true],
  ['outdated version', true, 'true', '2026-01-01', true],
  ['previous version', true, null, '2026-12-01', true],
  ['policy v2.2', true, null, '2026-12-12', true],
  ['previous candidate', true, null, '2026-12-14', true],
  ['signed out, policy v2.4', false, null, '2026-12-15', false],
  ['policy v2.4', true, null, '2026-12-15', true],
  ['policy v2.5', true, null, '2027-01-06', false],
  ['previous policy version', true, 'true', '2026-12-01', true],
] satisfies [string, boolean, string | null, string | null, boolean][])('%s checks the accepted policy version at startup', async (_name, authenticated, legacy, version, visible) => {
  useSessionStore.getState().status = authenticated ? 'authenticated' : 'anonymous';
  if (legacy) await AsyncStorage.setItem('meetpr.analytics.privacy_notice_confirmed', legacy);
  if (version) await AsyncStorage.setItem('meetpr.legal.accepted_version', version);
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<RootLayout />); });
    expect(renderer.root.findByProps({ testID: 'privacy-notice-sheet' }).props.visible).toBe(visible);
  } finally { act(() => renderer?.unmount()); }
});

test.each(['authenticated', 'anonymous'] as const)('%s startup treats a failed policy read as unconfirmed', async status => {
  useSessionStore.getState().status = status;
  mockedIsPrivacyNoticeConfirmed.mockRejectedValueOnce(new Error('Storage unavailable'));
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<RootLayout />); });
    expect(renderer.root.findByProps({ testID: 'privacy-notice-sheet' }).props.visible).toBe(status === 'authenticated');
    expect(renderer.root.findByType(AndroidUpdateSession).props.enabled).toBe(status === 'anonymous');
  } finally { act(() => renderer?.unmount()); }
});

test('restored session accepts the updated policy once across launches', async () => {
  const session = useSessionStore.getState();
  session.status = 'authenticated';
  session.user = { id: 'student', role: 'self_train_student', created_at: '', phone: null };
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<><RootLayout /><Index /></>); });
    expect(renderer.root.findByProps({ testID: 'privacy-notice-sheet' }).props.visible).toBe(true);
    expect(renderer.root.findAllByType(Text).some(node => node.props.children === 'Privacy Policy updated')).toBe(true);
    const agree = renderer.root.findAllByProps({ accessibilityRole: 'button', accessibilityLabel: 'Agree and continue' })[0];
    expect(agree).toBeDefined();
    await act(async () => { await agree.props.onPress(); });
    expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBe(LEGAL_VERSION);
    expect(renderer.root.findByProps({ testID: 'privacy-notice-sheet' }).props.visible).toBe(false);
    act(() => renderer.unmount());
    await act(async () => { renderer = create(<><RootLayout /><Index /></>); });
    expect(renderer.root.findByProps({ testID: 'privacy-notice-sheet' }).props.visible).toBe(false);
    expect(renderer.root.findByType(Redirect).props.href).toBe('/(student)/training');
    expect(jest.mocked(AsyncStorage.setItem).mock.calls.filter(([key]) => key === 'meetpr.legal.accepted_version')).toHaveLength(1);
  } finally {
    session.user = null;
    act(() => renderer?.unmount());
  }
});


test.each(['china', 'global'] as const)('%s demo skips consent without saving acceptance', async track => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', track);
  useSessionStore.getState().status = 'authenticated';
  const original = process.env.EXPO_PUBLIC_DEMO_MODE;
  process.env.EXPO_PUBLIC_DEMO_MODE = '1';
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<RootLayout />); });
    expect(renderer.root.findAllByType(Text).map(node => node.props.children)).not.toContain('Terms of Service and Privacy Policy');
    expect(useSessionStore.getState().bootstrap).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBeNull();
  } finally {
    act(() => renderer?.unmount());
    jest.restoreAllMocks();
    if (original === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
    else process.env.EXPO_PUBLIC_DEMO_MODE = original;
  }
});

test('a blocked coach deep link has no coach route and index redirects to login', async () => {
  const session = useSessionStore.getState();
  const previous = { status: session.status, user: session.user };
  Object.assign(session, { status: 'authenticated', user: { id: 'coach', role: 'coach' } });
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => { renderer = create(<><RootLayout /><Index /></>); });
    const coachGuard = () => renderer.root.findAllByType(Stack.Protected)
      .find(node => node.props.children.props?.name === '(coach)')?.props.guard;
    expect(coachGuard()).toBe(false);
    expect(renderer.root.findByType(Redirect).props.href).toBe('/login');

    jest.replaceProperty(coachApp, 'COACH_APP_ENABLED', true);
    await act(async () => { renderer.update(<><RootLayout /><Index /></>); });
    expect(coachGuard()).toBe(true);
    expect(renderer.root.findByType(Redirect).props.href).toBe('/(coach)/(tabs)/today');
  } finally {
    jest.restoreAllMocks();
    Object.assign(session, previous);
    act(() => renderer?.unmount());
  }
});

test('signing in after dismissing an Android update keeps the release skipped', async () => {
  const session = useSessionStore.getState();
  const initialState = AppState.currentState;
  let renderer: ReactTestRenderer | undefined;
  try {
    jest.replaceProperty(Platform, 'OS', 'android');
    AppState.currentState = 'active';
    mockedIsPrivacyNoticeConfirmed.mockResolvedValue(false);
    jest.spyOn(minimum, 'checkMinimumAndroidVersion').mockResolvedValue(null);
    const check = jest.spyOn(updates, 'checkForAndroidUpdate').mockResolvedValue({
      schemaVersion: 1, versionName: '1.0', versionCode: 20, packageName: 'com.meetpr.app',
      releaseNotes: 'Update', downloadUrl: 'https://dl.meetpr.cn/android/releases/20/meetpr-cn.apk',
    });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await act(async () => { renderer = create(<RootLayout />); });
    expect(alert).toHaveBeenCalledTimes(1);
    await act(async () => { alert.mock.calls[0][2]!.find(button => button.style === 'cancel')!.onPress!(); });
    session.user = { id: 'coach', role: 'coach', created_at: '', phone: null };
    session.status = 'authenticated';
    await act(async () => { renderer!.update(<RootLayout />); });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(1);
  } finally {
    act(() => renderer?.unmount());
    session.user = null;
    session.status = 'anonymous';
    AppState.currentState = initialState;
    jest.restoreAllMocks();
  }
});

function chinaStartup(cached = false) {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(tokens, 'getRefreshToken').mockResolvedValue(cached ? 'local' : null);
  jest.spyOn(tokens, 'getCachedUser').mockResolvedValue(cached
    ? { id: 'student', role: 'self_train_student', created_at: '', phone: null } : null);
  const fetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected network'));
  const minimumCheck = jest.spyOn(minimum, 'checkMinimumAndroidVersion').mockResolvedValue(null);
  const update = jest.spyOn(updates, 'checkForAndroidUpdate').mockResolvedValue(null);
  return () => {
    for (const call of [mockedConfigure, NetInfo.addEventListener, fetch, minimumCheck, update, useSessionStore.getState().bootstrap]) {
      expect(call).not.toHaveBeenCalled();
    }
  };
}

test('CN first launch stays offline through review and refusal, agreement opens an unchecked login', async () => {
  const offline = chinaStartup();
  const requests = jest.spyOn(api, 'apiRequest').mockResolvedValue({ studentPhoneAuth: true });
  let tree!: ReactTestRenderer;
  const press = async (label: string) => act(async () => {
    await tree.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0].props.onPress();
  });
  const copy = () => tree.root.findAllByType(Text).map(node => node.props.children);
  try {
    await act(async () => { tree = create(<RootLayout />); });
    expect(copy()).toContain('Terms of Service and Privacy Policy');
    expect(tree.root.findAllByType(Stack)).toHaveLength(0);
    offline();
    for (const [link, title] of [['Terms of Service', '用户服务协议'], ['Privacy Policy', '隐私政策']]) {
      await press(link);
      expect(tree.root.findAllByType(WebView)).toHaveLength(0);
      expect(copy()).toContain(`MeetPR ${title}`);
      if (link === 'Privacy Policy') expect(copy()).toContainEqual(expect.stringMatching(/^1\. 我们是谁/));
      await act(async () => tree.root.findAllByProps({ visible: true }).findLast(node => node.props.onRequestClose)!.props.onRequestClose());
      offline();
    }
    await press('Disagree');
    expect(copy()).toContain('You need to agree before using MeetPR');
    expect(copy()).not.toContain('Exit');
    expect(tree.root.findAllByType(Stack)).toHaveLength(0);
    offline();
    await press('Review and agree');
    expect(mockCleanGallery).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();
    await press('Agree');
    expect(requests).toHaveBeenCalledWith('/app/config', expect.anything());
    expect(mockCleanGallery).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('meetpr.legal.accepted_version')).toBe(LEGAL_VERSION);
    expect(tree.root.findAllByType(Stack.Screen).some(screen => screen.props.name === 'login')).toBe(true);
    await act(async () => { tree.update(<LoginRoute />); });
    expect(tree.root.findAllByProps({ accessibilityRole: 'checkbox' })[0].props.accessibilityState.checked).toBe(false);
  } finally { act(() => tree?.unmount()); jest.restoreAllMocks(); }
});

test.each([true, false])('CN restored session with current consent=%s never stacks the first-launch notice', async accepted => {
  const offline = chinaStartup(true);
  await AsyncStorage.setItem('meetpr.legal.accepted_version', accepted ? LEGAL_VERSION : '2026-12-12');
  let tree!: ReactTestRenderer;
  try {
    await act(async () => { tree = create(<RootLayout />); });
    const copy = tree.root.findAllByType(Text).map(node => node.props.children);
    expect(copy).not.toContain('Terms of Service and Privacy Policy');
    if (accepted) {
      expect(copy).not.toContain('Privacy Policy updated');
      expect(useSessionStore.getState().bootstrap).toHaveBeenCalledTimes(1);
    } else {
      expect(copy.filter(text => text === 'Privacy Policy updated')).toHaveLength(1);
      offline();
    }
  } finally { act(() => tree?.unmount()); jest.restoreAllMocks(); }
});

test.each(['zh', 'zh-Hant', 'en'] as const)('CN %s first notice is branded, scrollable and precedes the launch animation', async locale => {
  const offline = chinaStartup();
  setLocaleOverride(locale);
  let tree!: ReactTestRenderer;
  try {
    await act(async () => { tree = create(<RootLayout />); });
    const mark = tree.root.findByType(MeetPRMark);
    const scroll = tree.root.findByType(ScrollView);
    expect(scroll.findByType(MeetPRMark)).toBe(mark);
    expect(StyleSheet.flatten(scroll.props.style).backgroundColor).toBe(colors.bgBase);
    const texts = scroll.findAllByType(Text);
    const title = texts.find(node => node.props.children === t('appShell.privacy.firstTitle'));
    expect(StyleSheet.flatten(title?.props.style)).toMatchObject({ ...typography.headline });
    expect(texts.every(node => node.props.numberOfLines == null)).toBe(true);
    const agree = scroll.findAllByType(AppButton).find(node => node.props.label === t('appShell.privacy.firstAgree'));
    expect(agree?.props.variant).toBe('primary');
    expect(tree.root.findAllByProps({ testID: 'launch-splash' })).toHaveLength(0);
    offline();
  } finally { act(() => tree?.unmount()); setLocaleOverride(null); jest.restoreAllMocks(); }
});

test('Global fresh install never shows a first-launch notice or starts the CN gallery sweep', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'global');
  const requests = jest.spyOn(api, 'apiRequest');
  const read = jest.spyOn(tokens, 'getCachedUser');
  let tree!: ReactTestRenderer;
  try {
    await act(async () => { tree = create(<RootLayout />); });
    expect(tree.root.findAllByType(Text).map(node => node.props.children)).not.toContain('Terms of Service and Privacy Policy');
    expect(tree.root.findByProps({ testID: 'privacy-notice-sheet' }).props.visible).toBe(false);
    expect(requests).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(mockCleanGallery).not.toHaveBeenCalled();
    expect(useSessionStore.getState().bootstrap).toHaveBeenCalledTimes(1);
  } finally { act(() => tree?.unmount()); jest.restoreAllMocks(); }
});

test.each([false, true])('CN withdrawal never replays the splash or prompts a demo user (demo=%s)', async demo => {
  const previous = process.env.EXPO_PUBLIC_DEMO_MODE;
  process.env.EXPO_PUBLIC_DEMO_MODE = demo ? '1' : '0';
  chinaStartup();
  let tree!: ReactTestRenderer;
  try {
    await AsyncStorage.setItem('meetpr.legal.accepted_version', LEGAL_VERSION);
    await act(async () => { tree = create(<RootLayout />); });
    expect(mockPlaySplash).toHaveBeenCalledTimes(1);
    await AsyncStorage.removeItem('meetpr.legal.accepted_version');
    await act(async () => mockResetConsent());
    if (!demo) {
      const agree = tree.root.findAllByType(AppButton).find(node => node.props.label === 'Agree');
      expect(agree).toBeDefined();
      await act(async () => agree!.props.onPress());
    }
    expect(tree.root.findAllByType(Text).map(node => node.props.children)).not.toContain('Terms of Service and Privacy Policy');
    expect(mockPlaySplash).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    if (previous === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
    else process.env.EXPO_PUBLIC_DEMO_MODE = previous;
    jest.restoreAllMocks();
  }
});
