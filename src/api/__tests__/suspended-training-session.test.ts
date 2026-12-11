import { expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { accountSetSync } from '@/features/training/set-sync/runtime';
import { resetSessionForTests, useSessionStore } from '../session';

jest.mock('expo-secure-store');
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: () => () => {} }));

test('a suspended set upload survives returning to login and the same account sends it after restoration', async () => {
  resetSessionForTests();
  const id = '10000000-0000-4000-8000-000000000000';
  const exerciseId = '20000000-0000-4000-8000-000000000000';
  const logId = '30000000-0000-4000-8000-000000000000';
  const user = { id, role: 'coached_student' as const, phone: null, created_at: '2026-11-30T00:00:00Z' };
  const values = new Map([['accessToken', 'original'], ['refreshToken', 'refresh']]);
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async key => values.get(key) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => { values.set(key, value); });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async key => { values.delete(key); });
  let uploads = 0;
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = jest.fn<typeof fetch>(async url => {
    const path = new URL(String(url)).pathname;
    let status = 200;
    let body: unknown;
    if (path === '/auth/login') body = { user, access_token: 'restored', refresh_token: 'refresh2' };
    else if (path === '/sets/log') {
      if (++uploads === 1) { status = 401; body = { error: 'ACCOUNT_SUSPENDED' }; }
      else body = { id: logId, logged_at: '2026-11-30T12:00:00Z' };
    } else throw new Error('Unexpected route ' + path);
    return { ok: status === 200, status, text: async () => JSON.stringify(body) } as Response;
  });
  try {
    useSessionStore.setState({ status: 'authenticated', user });
    const first = accountSetSync(id).queue;
    await first.enqueue({ stableSetId: 'set', exerciseId, dayId: 'day', loggedDate: '2026-11-30', request: { plan_exercise_id: exerciseId, set_index: 0, weight_kg: '80', reps: 5, completed: true } });
    const settle = async () => { for (let i = 0; i < 200; i++) await Promise.resolve(); };
    await settle();
    expect(useSessionStore.getState()).toMatchObject({ status: 'anonymous', authenticationError: { code: 'ACCOUNT_SUSPENDED' } });
    await useSessionStore.getState().login({ phone: '13800138000', password: 'test' });
    const restored = accountSetSync(id).queue;
    await restored.ready; await settle();
    expect(uploads).toBe(2);
    expect(restored.pending()).toHaveLength(0);
    expect(restored.snapshot().confirmed.set.log.id).toBe(logId);
  } finally {
    resetSessionForTests(); globalThis.fetch = fetchBefore; await AsyncStorage.clear();
  }
});
