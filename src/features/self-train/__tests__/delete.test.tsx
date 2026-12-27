import { test, expect, jest, afterEach } from '@jest/globals';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSessionStore } from '@/api/session';
import { accountRepository } from '@/api/domains/account';
import { AccountSecuritySection } from '../../account/AccountSecuritySection';
import { SelfContext, CoachQueuesPaused } from '../context';
import { SelfStore } from '../store';
import { start } from '../engine';
import { AppButton, TextField } from '@/design';
import { ProfilePageRow } from '../../profile/ProfilePage';
import { PendingSetsDialog } from '../../training/set-sync/PendingSetsSignOut';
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
test('P13 confirmed account deletion still waits for unsent training and can be cancelled', async () => {
  const del = jest.spyOn(accountRepository, 'deleteAccount').mockRejectedValue(Error('blocked'));
  useSessionStore.setState({
    user: { id: 'me', role: 'self_train_student', phone: null, created_at: '' },
    bootstrapped: true,
    status: 'authenticated',
  });
  store = new SelfStore('me', AsyncStorage);
  await store.ready;
  await store.replace(start('one', ['squat'], Date.now(), []));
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
  await act(async () => tree.root.findByType(PendingSetsDialog).props.cancel());
  expect(del).not.toHaveBeenCalled();
});
