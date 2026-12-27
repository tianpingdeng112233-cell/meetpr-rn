import { expect, jest, test, afterEach } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Redirect } from 'expo-router';
import SessionRouter from '@/app/index';
import { redirectSystemPath } from '@/app/+native-intent';
import { SelfContext } from '../context';
import { SelfStore } from '../store';
import { onInvitation } from '../invitation';
import { demoState } from '../demo';
import { start } from '../engine';
jest.mock('expo-router', () => ({ Redirect: () => null }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@/api/session', () => ({
  useSessionStore: (selector: (s: unknown) => unknown) =>
    selector({ status: 'authenticated', user: { id: 'student', role: 'coached_student' }, bootstrapped: true }),
}));
let store: SelfStore, tree: ReactTestRenderer;
afterEach(async () => {
  await act(async () => tree?.unmount());
  store?.stop();
  await AsyncStorage.clear();
});
test('old student keeps coached route, switching three times preserves active and history, invite bypasses choice', async () => {
  store = new SelfStore('student', AsyncStorage, undefined, demoState('coached'));
  await store.ready;
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <SessionRouter />
      </SelfContext.Provider>,
    );
  });
  const route = () => tree.root.findByType(Redirect).props.href;
  expect(route()).toBe('/(student)/training');
  const draft = start('draft', ['demo-1'], Date.now(), []);
  await act(async () => {
    await store.replace(draft);
  });
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      await store.choose('self');
    });
    expect(route()).toBe('/(self-train)/self');
    await act(async () => {
      await store.choose('coached');
    });
    expect(route()).toBe('/(student)/training');
    expect(store.snapshot().active).toEqual(draft);
    expect(store.snapshot().coached).toHaveLength(72);
  }
  await act(async () => {
    await store.choose('self');
  });
  expect(redirectSystemPath({ initial: true, path: 'https://app.meetpr.cn/i/XK7MPQ2RVT' })).toBe('/');
  let off!: () => void;
  await act(async () => {
    off = onInvitation(() => void store.choose('coached'));
  });
  expect(route()).toBe('/(student)/training');
  off();
});
