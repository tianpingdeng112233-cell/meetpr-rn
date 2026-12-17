import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { LEGAL_VERSION } from '@/analytics/legal';
import { configure, flushNow, resetAnalyticsForTests, track } from '@/analytics/client';
import { AnalyticsEvent, type AnalyticsBatchEnvelope } from '@/analytics/types';
import { ANALYTICS_QUEUE_KEY, ANALYTICS_ANON_ID_KEY } from '@/analytics/storage';
import { credentialScope } from '@/api/token-store';
import { resetSessionForTests, useSessionStore } from '@/api/session';
import { setLocaleOverride } from '@/i18n';
import GlobalLoginScreen from '../GlobalLoginScreen';
import GlobalRegisterScreen from '../GlobalRegisterScreen';

jest.mock('expo-secure-store');
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({}) }));
const mockGoogle = jest.fn<() => Promise<string | null>>();
jest.mock('../google-oauth', () => ({ useGoogleOAuth: () => mockGoogle }));

const hint = 'Please read and agree to the Terms of Service and Privacy Policy first.';
let tree: ReactTestRenderer;
const batches: { body: AnalyticsBatchEnvelope; headers: Headers }[] = [];
const control = (role: string, label?: string) => tree.root.findAll(node =>
  node.props.accessibilityRole === role && (!label || node.props.accessibilityLabel === label))[0];
const showsHint = () => tree.root.findAllByType(Text).some(node => node.props.children === hint);
const acceptedVersionKey = 'meetpr.legal.accepted_version';
const accepted = () => AsyncStorage.getItem(acceptedVersionKey);
type DelayedStep = 'consent read' | 'installation read' | 'config fetch';
let delay: ((step: DelayedStep) => Promise<void> | undefined) | undefined;

beforeEach(async () => {
  setLocaleOverride('en');
  resetSessionForTests();
  await AsyncStorage.clear();
  jest.mocked(AsyncStorage.setItem).mockClear();
  batches.length = 0;
  delay = undefined;
  await configure({
    storage: {
      getItem: async key => {
        if (key === acceptedVersionKey) await delay?.('consent read');
        if (key.startsWith(ANALYTICS_ANON_ID_KEY)) await delay?.('installation read');
        return AsyncStorage.getItem(key);
      },
      setItem: AsyncStorage.setItem,
      removeItem: AsyncStorage.removeItem,
      getAllKeys: AsyncStorage.getAllKeys,
      multiRemove: AsyncStorage.multiRemove,
    },
    owner: () => {
      const session = useSessionStore.getState();
      return session.status === 'authenticated' && session.user ? session.user.id + ':' + credentialScope() : null;
    },
    accessTokenProvider: async () => 'test-token',
    fetch: async (_url, request) => {
      if (!request?.body) await delay?.('config fetch');
      if (request?.body) batches.push({ body: JSON.parse(String(request.body)), headers: new Headers(request.headers) });
      return { status: request?.body ? 204 : 200, json: async () => ({ enabled: true, sample_rate: 1 }) } as Response;
    },
  });
  mockGoogle.mockReset().mockResolvedValue('google-token');
});
afterEach(() => {
  act(() => tree?.unmount());
  resetAnalyticsForTests();
  jest.restoreAllMocks();
  setLocaleOverride(null);
});

function openForm(action: string) {
  act(() => { tree = create(action === 'Create account' ? <GlobalRegisterScreen /> : <GlobalLoginScreen />); });
  const [email, password] = tree.root.findAllByType(TextInput);
  act(() => {
    email.props.onChangeText('student@example.com');
    password.props.onChangeText('password8');
  });
}

describe.each(['Sign in', 'Create account', 'Continue with Google'])('%s', action => {
  test('requires explicit consent before starting a request or Google authorization', async () => {
    const request = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    openForm(action);
    await act(async () => control('button', action).props.onPress());
    expect(request).not.toHaveBeenCalled();
    expect(mockGoogle).not.toHaveBeenCalled();
    expect(showsHint()).toBe(true);
    expect(await accepted()).toBeNull();
    act(() => control('checkbox').props.onPress());
    expect(showsHint()).toBe(false);
  });

  test.each([true, false])('server success=%s controls the saved version and analytics gate', async success => {
    const user = { id: '00000000-0000-4000-8000-000000000001', role: 'coached_student', phone: null, createdAt: '2026-09-04T12:00:00Z' };
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: success, status: success ? 200 : 401,
      text: async () => JSON.stringify(success ? { user, accessToken: 'access', refreshToken: 'refresh' } : { error: 'AUTH_INVALID_CREDENTIALS' }),
    } as Response);
    await track(AnalyticsEvent.AppOpen, { cold: true });
    await flushNow();
    expect(batches).toHaveLength(0);
    expect((await AsyncStorage.getAllKeys()).filter(key =>
      key.startsWith(ANALYTICS_QUEUE_KEY) || key.startsWith(ANALYTICS_ANON_ID_KEY))).toEqual([]);
    openForm(action);
    act(() => control('checkbox').props.onPress());
    expect(await accepted()).toBeNull();
    await act(async () => control('button', action).props.onPress());
    expect(request).toHaveBeenCalled();
    expect(useSessionStore.getState().status).toBe(success ? 'authenticated' : 'anonymous');
    const writes = jest.mocked(AsyncStorage.setItem).mock.calls.filter(([key]) => key === acceptedVersionKey);
    expect(writes).toHaveLength(success ? 1 : 0);
    expect(await accepted()).toBe(success ? LEGAL_VERSION : null);
    await track(AnalyticsEvent.AppOpen, { cold: false });
    await flushNow();
    if (success) {
      expect(batches).toHaveLength(1);
      expect(batches[0].body.events).toMatchObject([{ name: 'app_open', props: { cold: false } }]);
      expect(batches[0].headers.get('X-MeetPR-Event-Auth')).toBe('required');
      expect(batches[0].headers.get('Authorization')).toBe('Bearer test-token');
      await act(async () => useSessionStore.getState().logout());
      expect(await accepted()).toBe(LEGAL_VERSION);
      act(() => tree.unmount());
      openForm('Sign in');
      expect(control('checkbox').props.accessibilityState.checked).toBe(false);
    } else {
      expect(batches).toHaveLength(0);
      if (action !== 'Create account') {
        expect(control('checkbox').props.accessibilityState.checked).toBe(true);
        await act(async () => control('button', action).props.onPress());
        expect(request).toHaveBeenCalledTimes(2);
        expect(await accepted()).toBeNull();
      }
    }
  });
});

test('cancelling Google after checking the agreement leaves consent unrecorded', async () => {
  const request = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
  mockGoogle.mockResolvedValueOnce(null);
  openForm('Continue with Google');
  act(() => control('checkbox').props.onPress());
  await act(async () => control('button', 'Continue with Google').props.onPress());
  expect(mockGoogle).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  expect(await accepted()).toBeNull();
});


test.each(['consent read', 'installation read', 'config fetch'] as const)('a slow analytics %s neither blocks login nor loses the first signed screen', async step => {
  const user = { id: '00000000-0000-4000-8000-000000000001', role: 'coached_student', phone: null, createdAt: '2026-09-04T12:00:00Z' };
  jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true, status: 200, text: async () => JSON.stringify({ user, accessToken: 'access', refreshToken: 'refresh' }),
  } as Response);
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  delay = current => current === step ? blocked : undefined;
  openForm('Sign in');
  await track(AnalyticsEvent.AppOpen, { cold: true });
  act(() => control('checkbox').props.onPress());
  await act(async () => control('button', 'Sign in').props.onPress());
  expect(useSessionStore.getState().status).toBe('authenticated');
  const first = track(AnalyticsEvent.ScreenView, { screen: 'dashboard' });
  release();
  await first;
  await flushNow();
  expect(batches).toHaveLength(1);
  expect(batches[0].body.events).toMatchObject([{ name:'screen_view', props:{ screen:'dashboard' } }]);
  expect(batches[0].headers.get('X-MeetPR-Event-Auth')).toBe('required');
});
