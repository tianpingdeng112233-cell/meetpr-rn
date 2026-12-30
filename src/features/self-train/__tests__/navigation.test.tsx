import { latestUpdate } from '@/features/update-notes/catalog';
import { Stack } from 'expo-router';
import { plansRepository } from '@/api/domains/plans';
import { selfApi } from '@/api/domains/self-train';
import { setsRepository } from '@/api/domains/sets';
import { onboardingRepository } from '@/api/domains/onboarding';
import { expect, jest, test, beforeEach, afterEach } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useSessionStore } from '@/api/session';
import { bindKeys, bindRepository, type BindRequest } from '@/api/domains/bind';
import { ThemeProvider } from '@/design';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SelfContext } from '../context';
import { SelfStore } from '../store';
import { demoState } from '../demo';
import { start } from '../engine';
import { RootNavigator } from '@/navigation/AppShell';
const mockOutbox = jest.fn(() => () => {});
jest.mock('@/features/chat/exercise-note-outbox', () => ({
  startExerciseNoteOutbox: (id: string) => mockOutbox(),
}));
jest.mock('@/features/chat/realtime', () => ({ useChatRealtimeLifecycle: jest.fn() }));
jest.mock('@/features/chat/chat-videos', () => ({ useChatVideoSession: jest.fn() }));
jest.mock('@/features/training/set-sync/runtime', () => ({ accountSetSync: () => ({ stop: jest.fn() }) }));
jest.mock('@/features/training/video-upload/manager', () => ({ videoUploadManager: { start: jest.fn() } }));
jest.mock('@/features/training/video-upload/VideoUploadNotificationSession', () => ({
  VideoUploadNotificationSession: () => null,
}));
jest.mock('@/features/notifications/PlanNotificationSession', () => ({
  PlanNotificationSession: () => null,
}));
jest.mock('@/features/launch/launch-ready', () => ({ useReportBindGateLaunchState: jest.fn() }));
jest.mock('@/features/training/week-dates', () => ({ weekDatesFor: () => ({ restore: jest.fn() }) }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate }),
  Stack: Object.assign(
    ({ layout, children }: any) => layout({ children, state: { index: 0, routes: [{ name: 'index' }] } }),
    {
      Screen: ({ name }: { name: string }) => name,
      Protected: ({ guard, children }: any) => (guard ? children : null),
    },
  ),
}));
let tree: ReactTestRenderer, store: SelfStore;
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
beforeEach(() => {
  jest.spyOn(plansRepository, 'seenIntros').mockResolvedValue({ seen: ['student_update_1'] });
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  store?.stop();
  client.clear();
  jest.restoreAllMocks();
  mockOutbox.mockClear();
  mockNavigate.mockClear();
  await AsyncStorage.clear();
});
async function render(role: 'self_train_student' | 'coached_student', accepted = false, persona: 'new' | 'regular' = 'regular') {
  const user = { id: 'student', role, phone: null, created_at: '' };
  useSessionStore.setState({ status: 'authenticated', bootstrapped: true, user });
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({
    bind_request: accepted ? ({ student_id: user.id, status: 'accepted', ended_at: null } as BindRequest) : null,
  });
  store = new SelfStore(user.id, undefined, undefined, demoState(persona));
  await store.ready;
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <SelfContext.Provider value={store}>
            <RootNavigator />
          </SelfContext.Provider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}
test.each([false, true])('P10 coach sessions follow accepted binding %s', async (accepted) => {
  await render('coached_student', accepted);
  expect(mockOutbox).toHaveBeenCalledTimes(accepted ? 1 : 0);
});
test.each(['self_train_student', 'coached_student'] as const)(
  'P23 calculator accessible to %s without opening student tabs',
  async (role) => {
    await render(role);
    expect(tree.toJSON()).toContain('progress/calculator');
    expect(tree.toJSON()).not.toContain('(student)');
  },
);

test('P10 stale accepted cache cannot start queues after unbinding', async () => {
  client.setQueryData(bindKeys.mine, {
    bind_request: { student_id: 'student', status: 'accepted', ended_at: null },
  });
  await render('coached_student', false);
  expect(mockOutbox).not.toHaveBeenCalled();
});

test('P11 production navigator consumes only the matching rest source and never resumes self on a coach tap', async () => {
  let open!: () => void;
  const native = {
    consumeOpenRequest: jest.fn<() => unknown>().mockReturnValue(null),
    addListener: (event: string, callback: () => void) => {
      if (event === 'onOpenTraining') open = callback;
      return { remove: jest.fn() };
    },
  };
  const expo = jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core');
  const original = expo.requireOptionalNativeModule;
  jest
    .spyOn(expo, 'requireOptionalNativeModule')
    .mockImplementation((name) => (name === 'RestTimerNotification' ? native : original(name)));
  await render('coached_student', true);
  await act(async () => {
    await store.replace(start('mine', ['demo-0'], Date.now(), []));
    await store.act({ type: 'pause' });
  });
  expect(open).toBeDefined();
  async function tap(source: string, owner: string, workoutId?: string) {
    native.consumeOpenRequest.mockReturnValueOnce({ source, owner, workoutId });
    await act(async () => {
      open();
      await new Promise((r) => setTimeout(r, 60));
    });
  }
  await tap('self', 'student', 'old');
  await tap('coached', 'other');
  expect(mockNavigate).not.toHaveBeenCalled();
  await tap('self', 'student', 'mine');
  expect(mockNavigate).toHaveBeenCalledWith('/(self-train)/self');
  expect(store.snapshot().mode).toBe('self');
  await act(async () => {
    await store.act({ type: 'pause' });
  });
  await tap('coached', 'student');
  expect(mockNavigate).toHaveBeenLastCalledWith('/(student)/training');
  expect(store.snapshot().mode).toBe('coached');
  expect(store.snapshot().active?.pausedAt).not.toBeNull();
});

test('P26 P27 P28 switching keeps one live outbox and the same mounted student screen', async () => {
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(null);
  await render('coached_student', true);
  await act(async () => {
    await store.choose('coached');
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  const student = () => tree.root.findAllByType(Stack.Screen).find((n) => n.props.name === '(student)');
  const before = student();
  expect(before).toBeDefined();
  await act(async () => {
    await store.choose('self');
  });
  expect(student() === before).toBe(true);
  await act(async () => {
    await store.choose('coached');
  });
  expect(student() === before).toBe(true);
  expect(mockOutbox).toHaveBeenCalledTimes(1);
});

test('P26 a failed binding refresh cannot stop the existing live chat session', async () => {
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(null);
  await render('coached_student', true);
  await act(async () => {
    await store.choose('coached');
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
  jest.mocked(bindRepository.mine).mockRejectedValue({ status: 500 });
  await act(async () => {
    await store.choose('self');
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
  await act(async () => {
    await store.choose('coached');
  });
  expect(mockOutbox).toHaveBeenCalledTimes(1);
});

test.each(['new', 'regular'] as const)('144 unbound %s account checks history before the coached tab mounts', async (persona) => {
  const seen = jest.mocked(plansRepository.seenIntros).mockResolvedValue({ seen: [] });
  const put = jest.spyOn(plansRepository, 'acknowledgeUpdate').mockResolvedValue(undefined);
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [] });
  jest.spyOn(selfApi, 'workouts').mockResolvedValue({ workouts: [], has_more: false, next: 0 });
  await render('coached_student', false, persona);
  expect(tree.toJSON()).not.toContain('(student)');
  expect(seen).toHaveBeenCalledTimes(1);
  if (persona === 'new') expect(put).toHaveBeenCalledWith(latestUpdate);
  else expect(put).not.toHaveBeenCalled();
});
