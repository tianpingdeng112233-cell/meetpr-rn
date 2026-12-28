import { afterEach, expect, jest, test } from '@jest/globals';
import { useSessionStore } from '@/api/session';
import { SelfStore } from '@/features/self-train/store';
import { demoState } from '@/features/self-train/demo';
import { openStudentNotification } from '../open-student';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

let store: SelfStore;
afterEach(() => store.stop());

test('a notification waits for the open recorder, and only the latest one navigates', async () => {
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' }, bootstrapped: true, status: 'authenticated',
  });
  store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  await store.choose('self');
  const release = store.holdRecorder();
  const first = jest.fn();
  const second = jest.fn();
  const results = [openStudentNotification(store, 'me', first), openStudentNotification(store, 'me', second)];
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(store.snapshot().mode).toBe('self');
  release();
  expect(await Promise.all(results)).toEqual([false, true]);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
  expect(store.snapshot().mode).toBe('coached');
});
