import { afterEach, expect, jest, test } from '@jest/globals';
import bindingPreference from '@/demo/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { bindKeys, bindRepository, type BindRequest } from '@/api/domains/bind';
import { apiRequest } from '@/api/client';
import * as session from '@/api/session';
import { setsRepository } from '@/api/domains/sets';
import { useSessionStore } from '@/api/session';
import { accountSetSync } from '@/features/training/set-sync/runtime';
import { AccountSecuritySection } from '../AccountSecuritySection';
import { loadTrainingBinding, unbindTrainingCoach } from '@/features/onboarding/offline-binding';
import { Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { PermissionNoticeHost } from '@/features/permissions/PermissionNotice';
import { SelfContext } from '@/features/self-train/context';
import { SelfStore } from '@/features/self-train/store';
import { initial } from '@/features/self-train/sync';
import { Toast, dismissToast } from '@/design/Toast';
import { t } from '@/i18n';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: () => () => {} }));
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }));
const id = 'student';
let renderer: ReactTestRenderer;
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
afterEach(async () => {
  act(() => renderer?.unmount()); client.clear(); useSessionStore.setState({ user: null }); jest.restoreAllMocks(); await AsyncStorage.clear();
});

test.each(['self', 'coached'] as const)('unbinding is offered only with a coach, and its failure is visible (%s)', async mode => {
  const studentId = 'unbind-' + mode;
  const binding = { id: 'bound', student_id: studentId, status: 'accepted', coach_display_name: 'Alex' } as BindRequest;
  useSessionStore.setState({ user: { id: studentId, role: 'coached_student', phone: null, created_at: '' } });
  client.setQueryData(bindKeys.mine, { bind_request: binding });
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: binding });
  jest.spyOn(session, 'authenticatedRequest').mockRejectedValue(Error('offline'));
  const store = new SelfStore(studentId, undefined, undefined, { ...initial(), available: true, mode });
  await store.ready;
  try {
    await act(async () => {
      renderer = create(
        <QueryClientProvider client={client}>
          <SelfContext.Provider value={store}>
            <PermissionNoticeHost />
            <AccountSecuritySection studentId={studentId} />
            <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}>
              <Toast />
            </SafeAreaInsetsContext.Provider>
          </SelfContext.Provider>
        </QueryClientProvider>,
      );
    });
    if (mode === 'self') {
      expect(renderer.root.findAll(n => /coach|Alex/i.test(n.props.accessibilityLabel ?? ''))).toHaveLength(0);
      return;
    }
    for (const label of ['Unbind coach, Alex', 'Unbind']) {
      await act(async () => renderer.root.findAll(n => n.props.accessibilityLabel === label && n.props.onPress)[0].props.onPress());
    }
    expect(renderer.root.findAllByType(Text).map(n => n.props.children)).toContain(t('account.unbind.failed'));
  } finally {
    act(() => dismissToast());
    store.stop();
  }
});

test('a transient marker write failure still identifies a self-unbind after a cold start', async () => {
  const studentId = 'cold-start-student';
  const binding = { id: 'first-binding', student_id: studentId, status: 'accepted', coach_id: 'coach', coach_display_name: 'Alex' } as BindRequest;
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: binding });
  const unbind = jest.spyOn(session, 'authenticatedRequest').mockResolvedValue(undefined);
  useSessionStore.setState({ user: { id: studentId, role: 'coached_student', phone: null, created_at: '' } });
  const key = 'meetpr.bind.self-unbound.' + studentId;
  const write = bindingPreference.setItem;
  let failed = false;
  jest.spyOn(bindingPreference, 'setItem').mockImplementation(async (storageKey, value) => {
    if (storageKey === key && !failed) { failed = true; throw new Error('disk busy'); }
    return write(storageKey, value);
  });
  await act(async () => { renderer = create(<QueryClientProvider client={client}><AccountSecuritySection studentId={studentId} /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  for (const label of ['Unbind coach, Alex', 'Unbind']) {
    await act(async () => renderer.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0].props.onPress());
  }
  expect(failed).toBe(true);
  expect(unbind).toHaveBeenCalledTimes(1);
  mine.mockResolvedValue({ bind_request: { ...binding, status: 'cancelled', ended_at: '2026-11-30T11:00:00Z' } });
  expect((await loadTrainingBinding(studentId, () => true)).bind_request).toBeNull();
  mine.mockResolvedValue({ bind_request: { ...binding, id: 'rebound' } });
  expect((await loadTrainingBinding(studentId, () => true)).bind_request?.id).toBe('rebound');
});

test('a lost unbind receipt after rebinding still recognizes the current ended binding', async () => {
  const studentId = 'rebound-student';
  const post = jest.spyOn(session, 'authenticatedRequest').mockResolvedValueOnce(undefined);
  await unbindTrainingCoach(studentId, 'previous-binding', () => true);
  post.mockRejectedValue(new Error('connection lost'));
  await expect(unbindTrainingCoach(studentId, 'new-binding', () => true)).rejects.toThrow('connection lost');
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: {
    id: 'new-binding', student_id: studentId, status: 'cancelled', ended_at: '2026-11-30T11:00:00Z',
  } as BindRequest });
  expect((await loadTrainingBinding(studentId, () => true)).bind_request).toBeNull();
});

test('persistently unavailable storage keeps the binding intact and the operation retryable', async () => {
  const send = jest.spyOn(session, 'authenticatedRequest').mockResolvedValue(undefined);
  const write = jest.spyOn(bindingPreference, 'setItem').mockRejectedValue(new Error('disk unavailable'));
  await expect(unbindTrainingCoach('student-disk', 'binding', () => true)).rejects.toThrow('disk unavailable');
  expect(send).not.toHaveBeenCalled();
  expect(await bindingPreference.getItem('meetpr.bind.self-unbound.student-disk')).toBeFalsy();
  write.mockRestore();
  await unbindTrainingCoach('student-disk', 'binding', () => true);
  expect(send).toHaveBeenCalledTimes(1);
});

test('confirming unbind waits for pending sets and returns to the invite gate without a coach-initiated notice', async () => {
  const binding = { id: 'binding', student_id: id, status: 'accepted', coach_id: 'coach', coach_display_name: 'Alex' } as BindRequest;
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: binding });
  useSessionStore.setState({ user: { id, role: 'coached_student', phone: null, created_at: '' } });
  let finish!: (result: { id: string; logged_at: string }) => void;
  jest.spyOn(setsRepository, 'upsert').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const { queue } = accountSetSync(id);
  await queue.enqueue({ stableSetId: 'set', exerciseId: 'squat', dayId: 'day', loggedDate: '2026-11-30', request: { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: 0, weight_kg: '80', reps: 5, completed: true } });
  const unbind = jest.spyOn(session, 'authenticatedRequest').mockResolvedValue(undefined);
  await act(async () => { renderer = create(<QueryClientProvider client={client}><AccountSecuritySection studentId={id} /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const press = async (label: string) => act(async () => { await renderer.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0].props.onPress(); });
  await press('Unbind coach, Alex'); await press('Unbind');
  expect(unbind).not.toHaveBeenCalled();
  await press('Sync before unbinding');
  expect(unbind).not.toHaveBeenCalled();
  await act(async () => { finish({ id: 'log', logged_at: '2026-11-30T10:00:00Z' }); });
  expect(unbind).toHaveBeenCalledTimes(1);
  expect(unbind).toHaveBeenCalledWith('/student/unbind', { method: 'POST', body: { expected_binding_id: binding.id } });
  expect(client.getQueryData(bindKeys.mine)).toEqual({ bind_request: null });
  expect(mockReplace).not.toHaveBeenCalled();
  mine.mockResolvedValue({ bind_request: { ...binding, status: 'cancelled', ended_at: '2026-11-30T11:00:00Z' } });
  expect((await loadTrainingBinding(id, () => true)).bind_request).toBeNull();
});

test.each(['Alex', 'Taylor'])('an old confirmation cannot unbind a new relationship with %s', async coach => {
  const studentId = 'student-' + coach;
  const binding = { id: 'old', student_id: studentId, status: 'accepted', coach_id: 'coach', coach_display_name: 'Alex' } as BindRequest;
  const current = { ...binding, id: 'rebound', coach_id: coach === 'Alex' ? binding.coach_id : 'new-coach', coach_display_name: coach };
  const mine = jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: binding });
  useSessionStore.setState({ user: { id: studentId, role: 'coached_student', phone: null, created_at: '' } });
  const post = jest.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce({ ok: false, status: 409, text: async () => JSON.stringify({ error: 'BINDING_CHANGED' }) } as Response)
    .mockResolvedValue({ ok: true, status: 200, text: async () => '{}' } as Response);
  jest.spyOn(session, 'authenticatedRequest').mockImplementation(apiRequest);
  await act(async () => { renderer = create(<QueryClientProvider client={client}><AccountSecuritySection studentId={studentId} /></QueryClientProvider>); });
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const press = async (label: string) => act(async () => { await renderer.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0].props.onPress(); });
  await settle();
  await press('Unbind coach, Alex');
  mine.mockResolvedValue({ bind_request: current });
  await press('Unbind');
  await settle();
  expect(client.getQueryData(bindKeys.mine)).toEqual({ bind_request: current });
  expect(renderer.root.findAll(node => node.props.accessibilityLabel === 'Unbind' && node.props.onPress)).toHaveLength(0);
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]?.body).toBe(JSON.stringify({ expected_binding_id: 'old' }));
  await press('Unbind coach, ' + coach);
  await press('Unbind');
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][1]?.body).toBe(JSON.stringify({ expected_binding_id: 'rebound' }));
  expect(client.getQueryData(bindKeys.mine)).toEqual({ bind_request: null });
});
