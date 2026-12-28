import { initial, type State } from '../sync';
import { test, expect, jest, afterEach } from '@jest/globals';
import { BindGate } from '@/navigation/BindGate';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { bindRepository, onboardingRepository } from '@/api/domains';
import { ProfileModal } from '@/features/profile/components';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSessionStore } from '@/api/session';
import { accountRepository } from '@/api/domains/account';
import { selfApi } from '@/api/domains/self-train';
import { AccountSecuritySection } from '../../account/AccountSecuritySection';
import { SelfContext, CoachQueuesPaused } from '../context';
import { SelfStore } from '../store';
import { start } from '../engine';
import { AppButton, TextField } from '@/design';
import { ProfilePageRow } from '../../profile/ProfilePage';
import { PendingSetsDialog, PendingSetsSignOut } from '../../training/set-sync/PendingSetsSignOut';
import { t } from '@/i18n';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));
jest.mock('react-native-video', () => 'Video');
jest.mock('react-native-compressor', () => ({}));
let tree: ReactTestRenderer, store: SelfStore;
afterEach(async () => {
  await act(async () => tree?.unmount());
  store?.stop();
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});
test.each([false, true])('P13 deletion warns about unsent or damaged training (damaged=%s)', async damaged => {
  const del = jest.spyOn(accountRepository, 'deleteAccount').mockRejectedValue(Error('blocked'));
  useSessionStore.setState({
    user: { id: 'me', role: 'self_train_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  store = new SelfStore('me', { read: async () => ({ ...initial(), damaged }), write: async () => {} });
  await store.ready;
  if (!damaged) await store.replace(start('one', ['squat'], Date.now(), []));
  store.stop();
  await act(async () => {
    tree = create(
      <QueryClientProvider client={new QueryClient()}>
        <SelfContext.Provider value={store}>
          <CoachQueuesPaused.Provider value={true}>
            <AccountSecuritySection studentId="me" />
          </CoachQueuesPaused.Provider>
        </SelfContext.Provider>
      </QueryClientProvider>,
    );
  });
  await act(async () => tree.root.findAllByType(ProfilePageRow).at(-1)!.props.onPress());
  await act(async () =>
    tree.root.findByType(TextField).props.onChangeText(t('student.accountSecurityViewModels.copy001')),
  );
  await act(async () =>
    tree.root
      .findAllByType(AppButton)
      .find((n) => n.props.variant === 'danger')!
      .props.onPress(),
  );
  expect(del).not.toHaveBeenCalled();
  expect(tree.root.findByType(PendingSetsDialog).props.unknown).toBe(damaged);
  await act(async () => tree.root.findByType(PendingSetsDialog).props.cancel());
  expect(del).not.toHaveBeenCalled();
});

test('P13 deletion locks on first tap and closing invalidates a slow check', async () => {
  const del = jest.spyOn(accountRepository, 'deleteAccount').mockRejectedValue(Error('blocked'));
  useSessionStore.setState({
    user: { id: 'me', role: 'self_train_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  store = new SelfStore('me', {
    write: async () => {},
    read: async () => {
      await wait;
      return initial();
    },
  });
  await act(async () => {
    tree = create(
      <QueryClientProvider client={new QueryClient()}>
        <SelfContext.Provider value={store}>
          <CoachQueuesPaused.Provider value={true}>
            <AccountSecuritySection studentId="me" />
          </CoachQueuesPaused.Provider>
        </SelfContext.Provider>
      </QueryClientProvider>,
    );
  });
  await act(async () => tree.root.findAllByType(ProfilePageRow).at(-1)!.props.onPress());
  await act(async () =>
    tree.root.findByType(TextField).props.onChangeText(t('student.accountSecurityViewModels.copy001')),
  );
  const confirm = () => tree.root.findAllByType(AppButton).find((n) => n.props.variant === 'danger')!;
  await act(async () => {
    confirm().props.onPress();
    confirm().props.onPress();
  });
  const locked = confirm().props.disabled;
  await act(async () => tree.root.findByType(ProfileModal).props.onClose());
  await act(async () => {
    release();
    await store.ready;
  });
  expect(del).not.toHaveBeenCalled();
  expect(locked).toBe(true);
});

test.each(['onDelete', 'onSignOut'])(
  'P13 unreadable self files warn before %s and cannot auto-exit',
  async (action) => {
    const leave = jest.fn(async () => {});
    useSessionStore.setState({
      user: { id: 'me', role: 'self_train_student', phone: null, created_at: '' },
      bootstrapped: true,
      status: 'authenticated',
    });
    store = new SelfStore('me', {
      write: async () => {},
      read: async () => {
        throw Error('unreadable disk');
      },
    });
    await store.ready;
    await act(async () => {
      tree = create(
        <QueryClientProvider client={new QueryClient()}>
          <SelfContext.Provider value={store}>
            <CoachQueuesPaused.Provider value={true}>
              <PendingSetsSignOut {...{ [action]: leave }} />
            </CoachQueuesPaused.Provider>
          </SelfContext.Provider>
        </QueryClientProvider>,
      );
    });
    await act(async () => tree.root.findByType(AppButton).props.onPress());
    expect(leave).not.toHaveBeenCalled();
    const dialog = tree.root.findByType(PendingSetsDialog);
    expect(dialog.props.onUpload).toBeUndefined();
    const oldSkip = dialog.props.skip;
    await act(async () => dialog.props.cancel());
    await act(async () => oldSkip());
    expect(leave).not.toHaveBeenCalled();
  },
);

test('P13 remount during a check unlocks the sheet and stale requests cannot restart deletion', async () => {
  const del = jest.spyOn(accountRepository, 'deleteAccount').mockRejectedValue(Error('blocked'));
  useSessionStore.setState({
    user: { id: 'me', role: 'self_train_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  store = new SelfStore('me', {
    write: async () => {},
    read: async () => {
      await wait;
      return initial();
    },
  });
  const client = new QueryClient();
  const screen = (value: SelfStore | null) => (
    <QueryClientProvider client={client}>
      <SelfContext.Provider value={value}>
        <CoachQueuesPaused.Provider value={true}>
          <AccountSecuritySection studentId="me" />
        </CoachQueuesPaused.Provider>
      </SelfContext.Provider>
    </QueryClientProvider>
  );
  await act(async () => {
    tree = create(screen(store));
  });
  await act(async () => tree.root.findAllByType(ProfilePageRow).at(-1)!.props.onPress());
  await act(async () =>
    tree.root.findByType(TextField).props.onChangeText(t('student.accountSecurityViewModels.copy001')),
  );
  const confirm = () => tree.root.findAllByType(AppButton).find((n) => n.props.variant === 'danger')!;
  await act(async () => confirm().props.onPress());
  await act(async () => tree.update(screen(null)));
  const locked = confirm().props.disabled;
  const stale = confirm().props.onPress;
  await act(async () => tree.root.findByType(ProfileModal).props.onClose());
  await act(async () => {
    release();
    await store.ready;
    stale();
  });
  expect(locked).toBe(false);
  expect(del).not.toHaveBeenCalled();
});

test.each([[true, 'days'], [true, 'entries'], [true, 'pending'], [true, ''], [false, 'days']])('offline binding error offers self mode when available=%s and used=%s', async (available, used) => {
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    bootstrapped: true, status: 'authenticated',
  });
  const offline = Error('offline');
  jest.spyOn(bindRepository, 'mine').mockRejectedValue(offline);
  jest.spyOn(onboardingRepository, 'get').mockRejectedValue(offline);
  for (const method of ['mode', 'workouts', 'logs', 'catalog'] as const)
    jest.spyOn(selfApi, method).mockRejectedValue(offline);
  const days = used === 'days' ? [{ id: 'day', name: 'Squat', exercise_ids: ['squat'], position: 0 }] : [];
  const entries = used === 'entries'
    ? [{ id: 'pr', lift: 'squat' as const, entry_date: '2026-12-27', weight_kg: 140, recorded_at: '2026-12-27T10:00:00.000Z' }] : [];
  let saved: State = { ...initial(), available, days, entries, modePending: used === 'pending' };
  store = new SelfStore('me', {
    read: async () => saved,
    write: async (_, next) => { saved = next; },
  });
  await store.ready;
  await act(async () => {
    tree = create(
      <QueryClientProvider client={new QueryClient()}>
        <SelfContext.Provider value={store}><BindGate studentId="me" /></SelfContext.Provider>
      </QueryClientProvider>,
    );
  });
  const buttons = tree.root.findAllByType(AppButton);
  expect(buttons.map(b => b.props.label)).toEqual(expect.arrayContaining([
    t('student.bindGateView.copy003'), t('student.bindGateView.copy006'),
  ]));
  const back = buttons.filter(b => b.props.label === t('self.mode.nameSelf'));
  expect(back).toHaveLength(available && used ? 1 : 0);
  if (available && used) {
    await act(async () => { back[0].props.onPress(); await store.settled(); });
    expect(saved).toMatchObject({ mode: 'self', modePending: true });
  }
});

test.each([true, false])('invite page offers training alone when self mode is available=%s', async (available) => {
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' }, bootstrapped: true, status: 'authenticated',
  });
  jest.spyOn(bindRepository, 'mine').mockResolvedValue({ bind_request: null });
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(null);
  for (const method of ['mode', 'workouts', 'logs', 'catalog'] as const)
    jest.spyOn(selfApi, method).mockRejectedValue(Error('offline'));
  let saved: State = { ...initial(), available };
  store = new SelfStore('me', { read: async () => saved, write: async (_, next) => { saved = next; } });
  await store.ready;
  let open = () => {};
  const Shell = () => { open = useUnboundShell()?.openDetails ?? open; return null; };
  await act(async () => {
    tree = create(<SelfContext.Provider value={store}><BindGate studentId="me"><Shell /></BindGate></SelfContext.Provider>);
  });
  await act(async () => open());
  const alone = tree.root.findAllByType(AppButton).filter(b => b.props.label === t('self.mode.noCoach'));
  expect(tree.root.findAllByProps({ placeholder: 'XXXXXXXXXX' }).length).toBeGreaterThan(0);
  expect(alone).toHaveLength(available ? 1 : 0);
  if (!available) return;
  await act(async () => { alone[0].props.onPress(); await store.settled(); });
  expect(saved).toMatchObject({ mode: 'self', modePending: true });
});

test('P13 binding error logout warns when self storage is unreadable', async () => {
  const logout = jest.fn(async () => {});
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
    logout,
  });
  jest.spyOn(bindRepository, 'mine').mockRejectedValue(Error('offline'));
  jest.spyOn(onboardingRepository, 'get').mockRejectedValue(Error('offline'));
  store = new SelfStore('me', {
    write: async () => {},
    read: async () => {
      throw Error('unreadable disk');
    },
  });
  await store.ready;
  await act(async () => {
    tree = create(
      <QueryClientProvider client={new QueryClient()}>
        <SelfContext.Provider value={store}>
          <BindGate studentId="me" />
        </SelfContext.Provider>
      </QueryClientProvider>,
    );
  });
  await act(async () =>
    tree.root.findByProps({ accessibilityLabel: t('student.bindGateView.copy007') }).props.onPress(),
  );
  expect(logout).not.toHaveBeenCalled();
  expect(tree.root.findByType(PendingSetsDialog).props.unknown).toBe(true);
});

test('withdrawing consent still asks before leaving with an unsynced workout', async () => {
  const withdraw = jest.fn(async () => {});
  useSessionStore.setState({
    user: { id: 'me', role: 'coached_student', phone: null, created_at: '' },
    status: 'authenticated',
    bootstrapped: true,
  });
  store = new SelfStore('me', { read: async () => initial(), write: async () => {} });
  await store.ready;
  await store.replace(start('one', ['squat'], Date.now(), []));
  store.stop();
  await act(async () => {
    tree = create(
      <QueryClientProvider client={new QueryClient()}>
        <SelfContext.Provider value={store}>
          <CoachQueuesPaused.Provider value={true}>
            <PendingSetsSignOut onSignOut={withdraw} />
          </CoachQueuesPaused.Provider>
        </SelfContext.Provider>
      </QueryClientProvider>,
    );
  });
  await act(async () => tree.root.findByType(AppButton).props.onPress());
  expect(tree.root.findByType(PendingSetsDialog).props.count).toBe(1);
  expect(withdraw).not.toHaveBeenCalled();
});
