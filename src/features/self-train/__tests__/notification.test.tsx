import { test, expect, jest, afterEach } from '@jest/globals';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSessionStore } from '@/api/session';
import { RestTimerNotificationSession } from '../../training/RestTimerNotificationSession';
import { VideoUploadNotificationSession } from '../../training/video-upload/VideoUploadNotificationSession';
import { SelfContext } from '../context';
import { SelfStore } from '../store';
import { demoState } from '../demo';
import { useStudentTabsStore } from '@/features/student-tabs';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }));
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: jest.fn() }),
  getLastNotificationResponseAsync: async () => ({
    notification: {
      request: { identifier: 'video-upload-failures', content: { data: { studentId: 'me', dayId: 'day' } } },
    },
  }),
  clearLastNotificationResponseAsync: async () => {},
}));
jest.mock('../../training/video-upload/failure-notifier', () => ({ configureVideoUploadChannel: jest.fn() }));
jest.mock('../../training/video-upload/manager', () => ({ videoUploadManager: { retryAll: jest.fn() } }));
let store: SelfStore, tree: ReactTestRenderer;
afterEach(async () => {
  await act(async () => tree?.unmount());
  store?.stop();
  jest.useRealTimers();
  await AsyncStorage.clear();
});
test('P11 video failure opens the right training day only after switching to coached', async () => {
  jest.useFakeTimers();
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  store = new SelfStore('me', AsyncStorage, undefined, demoState('regular'));
  await store.ready;
  const modes: string[] = [];
  mockNavigate.mockImplementation(() => modes.push(store.snapshot().mode));
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <VideoUploadNotificationSession />
      </SelfContext.Provider>,
    );
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(100);
  });
  expect(modes).toEqual(['coached']);
  expect(mockNavigate).toHaveBeenCalledWith('/(student)/training');
  expect(useStudentTabsStore.getState().videoNotificationDay).toEqual({ studentId: 'me', dayId: 'day' });
});

jest.mock('../../training/rest-timer-notification', () => ({
  listenForRestNotificationOpen: (open: () => void) => {
    open();
    return () => {};
  },
}));
test('P11 coach rest notification waits for the coached stack', async () => {
  jest.useFakeTimers();
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  store = new SelfStore('me', AsyncStorage, undefined, demoState('regular'));
  await store.ready;
  const modes: string[] = [];
  mockNavigate.mockImplementation(() => modes.push(store.snapshot().mode));
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <RestTimerNotificationSession />
      </SelfContext.Provider>,
    );
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(100);
  });
  expect(modes).toEqual(['coached']);
});
