import { test, expect, jest, afterEach } from '@jest/globals';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSessionStore } from '@/api/session';
import { RestTimerNotificationSession } from '../../training/RestTimerNotificationSession';
import { VideoUploadNotificationSession } from '../../training/video-upload/VideoUploadNotificationSession';
import { SelfContext, CoachQueuesPaused } from '../context';
import { SelfStore } from '../store';
import { demoState } from '../demo';
import { useStudentTabsStore } from '@/features/student-tabs';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockNavigate = jest.fn();
const mockClear = jest.fn(async () => {});
let mockTap: (response: unknown) => void;
const mockRetry = jest.fn<(id: string) => Promise<void>>().mockResolvedValue(undefined);
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }));
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: (listener: (response: unknown) => void) => {
    mockTap = listener;
    return { remove: jest.fn() };
  },
  getLastNotificationResponseAsync: async () => ({
    notification: {
      request: { identifier: 'video-upload-failures', content: { data: { studentId: 'me', dayId: 'day' } } },
    },
  }),
  clearLastNotificationResponseAsync: () => mockClear(),
}));
jest.mock('../../training/video-upload/failure-notifier', () => ({ configureVideoUploadChannel: jest.fn() }));
jest.mock('../../training/video-upload/manager', () => ({ videoUploadManager: { retryAll: mockRetry } }));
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
  store = new SelfStore('me', undefined, undefined, demoState('regular'));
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

test('a second upload tap during a recording is the one that opens', async () => {
  jest.useFakeTimers();
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  await store.choose('self');
  const release = store.holdRecorder();
  mockNavigate.mockClear();
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <VideoUploadNotificationSession />
      </SelfContext.Provider>,
    );
  });
  await act(async () => mockTap({
    notification: {
      date: 2, request: { identifier: 'video-upload-failures', content: { data: { studentId: 'me', dayId: 'later' } } },
    },
  }));
  expect(mockNavigate).not.toHaveBeenCalled();
  await act(async () => {
    release();
    await jest.advanceTimersByTimeAsync(100);
  });
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(useStudentTabsStore.getState().videoNotificationDay).toEqual({ studentId: 'me', dayId: 'later' });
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
  store = new SelfStore('me', undefined, undefined, demoState('regular'));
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

test('P29 video tap is consumed once only after the matching upload manager is ready', async () => {
  jest.useFakeTimers();
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  mockClear.mockClear();
  mockRetry.mockClear();
  const render = (ready?: string) => (
    <SelfContext.Provider value={store}>
      <CoachQueuesPaused.Provider value={!ready}>
        <VideoUploadNotificationSession readyOwner={ready} />
      </CoachQueuesPaused.Provider>
    </SelfContext.Provider>
  );
  await act(async () => {
    tree = create(render());
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(100);
  });
  expect(store.snapshot().mode).toBe('coached');
  expect(mockClear).not.toHaveBeenCalled();
  await act(async () => tree.update(render('other')));
  expect(mockRetry).not.toHaveBeenCalled();
  await act(async () => tree.update(render('me')));
  expect(mockRetry).toHaveBeenCalledWith('me');
  expect(mockRetry).toHaveBeenCalledTimes(1);
  expect(mockClear).toHaveBeenCalledTimes(1);
});
