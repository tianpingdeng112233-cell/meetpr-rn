import { afterEach, expect, jest, test } from '@jest/globals';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as Notifications from 'expo-notifications';
import { bindKeys } from '@/api/domains/bind';
import { planKeys } from '@/api/domains/plans';
import { PlanNotificationSession } from '../PlanNotificationSession';
let mockRealtime: (event: import('@/api/realtime').RealtimeEvent) => void;
jest.mock('@/features/chat/realtime', () => ({
  useChatRealtime: () => ({ subscribe: (listener: typeof mockRealtime) => {
    mockRealtime = listener;
    return () => { mockRealtime = () => {}; };
  } }),
}));
const mockNavigate = jest.fn();
const mockState = { bootstrapped: true, status: 'authenticated', user: { id: '10000000-0000-4000-8000-000000000000', role: 'coached_student' } };
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNavigate }) }));
jest.mock('@/api/session', () => ({ useSessionStore: Object.assign((selector: (state: typeof mockState) => unknown) => selector(mockState), { getState: () => mockState }) }));
jest.mock('expo-notifications', () => ({
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  clearLastNotificationResponseAsync: jest.fn(async () => {}),
}));
let tree: ReactTestRenderer;
let client: QueryClient;
afterEach(() => { if (tree) act(() => tree.unmount()); client?.clear(); mockState.user.role = 'coached_student'; jest.clearAllMocks(); });
test.each(['coached_student', 'self_train_student'])('native plan publication refreshes list/detail and %s binding metadata before opening training', async role => {
  mockState.user.role = role;
  client = new QueryClient(); const plan = '20000000-0000-4000-8000-000000000000';
  client.setQueryData(planKeys.list(mockState.user.id), []); client.setQueryData(planKeys.detail(plan), {});
  client.setQueryData(planKeys.handoff(mockState.user.id), {});
  client.setQueryData(bindKeys.mine, { bind_request: null });
  await act(async () => { tree = create(<QueryClientProvider client={client}><PlanNotificationSession /></QueryClientProvider>); });
  const response = { notification: { request: { identifier: 'shift', content: { data: { kind: 'plan_published', student_id: mockState.user.id, plan_id: plan } } } } } as unknown as Notifications.NotificationResponse;
  await act(async () => { jest.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls[0][0](response); });
  expect(client.getQueryState(planKeys.list(mockState.user.id))?.isInvalidated).toBe(true);
  expect(client.getQueryState(planKeys.detail(plan))?.isInvalidated).toBe(true);
  expect(client.getQueryState(planKeys.handoff(mockState.user.id))?.isInvalidated).toBe(role === 'coached_student');
  expect(client.getQueryState(bindKeys.mine)?.isInvalidated).toBe(role === 'coached_student');
  expect(mockNavigate).toHaveBeenCalledWith('/(student)/training');
  expect(Notifications.clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
});

test('147 incoming realtime messages invalidate training, outbound and foreign sessions do not', async () => {
  client = new QueryClient();
  const key = planKeys.detail('current');
  client.setQueryData(planKeys.handoff(mockState.user.id), { current_plan_id: 'current' });
  client.setQueryData(key, { trainee_id: mockState.user.id, day_skip_enabled: true, days: [] });
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <PlanNotificationSession />
      </QueryClientProvider>,
    );
  });
  const senderId = mockState.user.id;
  const message = { type: 'chat.message' as const, conversationId: 'thread', seq: 1, senderId };
  mockRealtime(message);
  expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  mockState.user.id = 'other';
  try {
    mockRealtime({ ...message, senderId: 'coach' });
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  } finally {
    mockState.user.id = senderId;
  }
  mockRealtime({ ...message, senderId: 'coach' });
  expect(client.getQueryState(key)?.isInvalidated).toBe(true);
});

test.each(['disabled', 'enabled', 'existing', 'cold', 'both'])('147R7 %s chat burst only refreshes eligible current plan once after flight', async mode => {
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  const student = mockState.user.id;
  const key = planKeys.detail('current');
  const history = planKeys.detail('old');
  const detail = { trainee_id: student, day_skip_enabled: mode === 'enabled' || mode === 'cold' || mode === 'both',
    days: mode === 'existing' ? [{ skip: { status: 'pending' } }] : [] };
  client.setQueryData(planKeys.handoff(student), { current_plan_id: 'current' });
  client.setQueryData(history, detail);
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  let calls = 0;
  const observer = new QueryObserver(client, { queryKey: key, staleTime: Infinity, queryFn: async () => {
    if (++calls === 1) await slow;
    return detail;
  } });
  let releaseHandoff: (() => void) | undefined;
  if (mode === 'both') {
    void client.fetchQuery({ queryKey: planKeys.handoff(student), queryFn: async () => {
      await new Promise<void>(resolve => { releaseHandoff = resolve; });
      return { current_plan_id: 'current' };
    } });
  }
  if (mode !== 'cold' && mode !== 'both') client.setQueryData(key, detail);
  const stop = observer.subscribe(() => {});
  await act(async () => { tree = create(<QueryClientProvider client={client}><PlanNotificationSession /></QueryClientProvider>); });
  const receive = jest.mocked(Notifications.addNotificationReceivedListener).mock.calls[0][0];
  const chat = { kind: 'chat_message', student_id: student, conversation_id: '20000000-0000-4000-8000-000000000000' };
  const incoming = () => mockRealtime({ type: 'chat.message', conversationId: 'thread', seq: 1, senderId: 'coach' });
  try {
    incoming();
    receive({ request: { content: { data: chat } } } as unknown as Notifications.Notification);
    incoming();
    await act(async () => releaseHandoff?.());
    expect(calls).toBe(mode === 'disabled' ? 0 : 1);
    expect(client.getQueryState(history)?.isInvalidated).toBe(false);
    await act(async () => release());
    expect(calls).toBe(mode === 'disabled' ? 0 : 2);
    expect(client.getQueryState(planKeys.handoff(student))?.isInvalidated).toBe(mode !== 'disabled');
  } finally { release(); stop(); }
});
