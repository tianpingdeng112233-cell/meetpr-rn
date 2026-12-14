import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { configure, resetAnalyticsForTests } from '@/analytics/client';
import { EventFlusher } from '@/analytics/flusher';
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
const control = (role: string, label?: string) => tree.root.findAll(node =>
  node.props.accessibilityRole === role && (!label || node.props.accessibilityLabel === label))[0];
const showsHint = () => tree.root.findAllByType(Text).some(node => node.props.children === hint);
const acceptedVersionKey = 'meetpr.legal.accepted_version';
const accepted = () => AsyncStorage.getItem(acceptedVersionKey);

beforeEach(async () => {
  setLocaleOverride('en');
  resetSessionForTests();
  await AsyncStorage.clear();
  jest.mocked(AsyncStorage.setItem).mockClear();
  await configure({ fetch: async () => ({ status: 200, json: async () => ({ enabled: true, sample_rate: 1 }) }) as Response });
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
    const gate = jest.spyOn(EventFlusher.prototype, 'setPrivacyGate');
    openForm(action);
    act(() => control('checkbox').props.onPress());
    expect(await accepted()).toBeNull();
    await act(async () => control('button', action).props.onPress());
    expect(request).toHaveBeenCalled();
    expect(useSessionStore.getState().status).toBe(success ? 'authenticated' : 'anonymous');
    const writes = jest.mocked(AsyncStorage.setItem).mock.calls.filter(([key]) => key === acceptedVersionKey);
    expect(writes).toHaveLength(success ? 1 : 0);
    expect(await accepted()).toBe(success ? '2026-12-12' : null);
    if (success) {
      expect(gate).toHaveBeenCalledWith(true);
      await act(async () => useSessionStore.getState().logout());
      expect(await accepted()).toBe('2026-12-12');
      act(() => tree.unmount());
      openForm('Sign in');
      expect(control('checkbox').props.accessibilityState.checked).toBe(false);
    } else {
      expect(gate).not.toHaveBeenCalled();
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
