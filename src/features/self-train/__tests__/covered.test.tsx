import { UnboundShellContext, useUnboundShell } from '@/navigation/unbound-shell';
import { test, expect, jest, afterEach } from '@jest/globals';
import { SelfStore } from '../store';
import { demoState } from '../demo';
import { SelfContext } from '../context';
import { PermissionNoticeHost } from '../../permissions/PermissionNotice';
import { useNotice, showPermissionNotice } from '../../permissions/notice-store';
import { StudentSurface } from '@/navigation/student-visibility';
import { RestRingIntroduction } from '../../training/rest-timer-session';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useState, createRef, useLayoutEffect } from 'react';
import { coachFeedback, useStudentFeedback } from '@/navigation/student-feedback';
import { Toast } from '@/design/Toast';
import { AppState, Modal, Text, ToastAndroid, View } from 'react-native';
import { ThemeProvider } from '@/design';
import { RestTimer, type RestTimerHandle } from '../../training/RestTimer';
import { PlanNoticeDialog } from '../../training/PlanNoticeDialog';
import { writeRestPreference } from '../../settings/storage';
import { reconcileTrainingReminders } from '../../settings/reminder-lifecycle';
import { offerUploadNotification } from '../../permissions/notification-permission';
import * as Notifications from 'expo-notifications';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: async () => ({ status: 'undetermined', canAskAgain: true, granted: false }),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getAllScheduledNotificationsAsync: async () => [{ identifier: 'training-reminder-1' }, { identifier: 'other' }],
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
}));
let tree: ReactTestRenderer;
afterEach(async () => {
  await act(async () => tree?.unmount());
  jest.useRealTimers();
});
test('a new account without reminder settings clears only previous training requests', async () => {
  await reconcileTrainingReminders('fresh', () => true);
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith('training-reminder-1');
  expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledTimes(1);
});

test('P27 P28 hidden stack keeps local state and the timer, suppresses dialogs and reloads the next preset', async () => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  await (await RestRingIntroduction.load('bound')).markSettingsShown();
  const timer = createRef<RestTimerHandle>();
  const mounted = jest.fn(() => 1);
  function ChatDraft() {
    const [id] = useState(mounted);
    return <Text>{id}</Text>;
  }
  const render = (hidden: boolean) => (
    <ThemeProvider>
      <StudentSurface hidden={hidden}>
        <ChatDraft />
        <RestTimer ref={timer} studentId="bound" visible accessory={false} />
        <PlanNoticeDialog
          coach="x"
          notice={{ id: 'plan', name: 'A', days: [], kind: 'new', last: [1, 1, 1], status: 'current', partial: false }}
          accept={jest.fn()}
          dismiss={jest.fn()}
        />
      </StudentSurface>
    </ThemeProvider>
  );
  const labels = () => tree.root.findAllByType(Text).map((n) => n.props.children);
  const start = () => timer.current!.startForSet({ accessory: false, exerciseName: 'a' }, 'row');
  await act(async () => {
    tree = create(render(false));
  });
  await act(async () => start());
  expect(labels()).toContain('3:00');
  await act(async () => tree.update(render(true)));
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(
    tree.root
      .findAllByType(View)
      .some((n) => n.props.importantForAccessibility === 'no-hide-descendants' && n.props.pointerEvents === 'none'),
  ).toBe(true);
  await act(async () => {
    jest.advanceTimersByTime(5000);
    await writeRestPreference('bound', { main: 90, accessory: 30, sound: false, vibration: false });
  });
  await act(async () => tree.update(render(false)));
  expect(mounted).toHaveBeenCalledTimes(1);
  expect(labels()).toContain('2:55');
  await act(async () => start());
  expect(labels()).toContain('1:30');
});

test('a late upload permission request cannot cover self mode', async () => {
  AppState.currentState = 'active';
  const store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <PermissionNoticeHost />
      </SelfContext.Provider>,
    );
  });
  await act(async () => {
    void showPermissionNotice('upload');
  });
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(useNotice.getState().notice).toBeNull();
  store.stop();
});

test('coach upload permission cannot appear after the user accepts the rationale and switches modes', async () => {
  AppState.currentState = 'active';
  const store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  await store.choose('coached');
  let release!: () => void;
  const channel = new Promise<void>((r) => {
    release = r;
  });
  let pending!: Promise<void>;
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <PermissionNoticeHost />
      </SelfContext.Provider>,
    );
    pending = offerUploadNotification(() => channel);
  });
  expect(useNotice.getState().notice?.kind).toBe('upload');
  await act(async () => {
    useNotice.getState().notice!.finish(true);
  });
  await act(async () => {
    await store.choose('self');
  });
  release();
  await pending;
  store.stop();
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

test('unbound coach shell stays with student tabs and never covers self tools', async () => {
  const store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  function Shell() {
    return <Text>{useUnboundShell() ? 'shell' : 'full'}</Text>;
  }
  await act(async () => {
    tree = create(
      <SelfContext.Provider value={store}>
        <UnboundShellContext.Provider value={{ pending: null, openDetails: jest.fn() }}>
          <StudentSurface hidden>
            <Shell />
          </StudentSurface>
          <Shell />
        </UnboundShellContext.Provider>
      </SelfContext.Provider>,
    );
  });
  store.stop();
  expect(tree.root.findAllByType(Text).map((n) => n.props.children)).toEqual(['shell', 'full']);
});

test('P39 late native feedback stays with its originating surface and switching clears a live toast', async () => {
  const store = new SelfStore('me', undefined, undefined, demoState('regular'));
  await store.ready;
  await store.choose('coached');
  const android = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  let send!: typeof coachFeedback.android;
  function SharedPage() {
    const { android } = useStudentFeedback();
    useLayoutEffect(() => { send = android; }, [android]);
    return null;
  }
  try {
    await act(async () => {
      tree = create(<ThemeProvider><SelfContext.Provider value={store}>
        <PermissionNoticeHost /><SharedPage />
        <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 0, left: 0, right: 0 }}><Toast /></SafeAreaInsetsContext.Provider>
      </SelfContext.Provider></ThemeProvider>);
    });
    const previous = send;
    await act(async () => coachFeedback.toast('coach'));
    const labels = () => tree.root.findAllByType(Text).map(n => n.props.children);
    expect(labels()).toContain('coach');
    await act(async () => { await store.choose('self'); });
    expect(labels()).not.toContain('coach');
    previous('late', ToastAndroid.SHORT);
    send('current', ToastAndroid.SHORT);
    const fromSelf = send;
    await act(async () => { await store.choose('coached'); });
    fromSelf('late self', ToastAndroid.SHORT);
    expect(android.mock.calls).toEqual([['current', ToastAndroid.SHORT]]);
  } finally {
    android.mockRestore();
    store.stop();
  }
});
