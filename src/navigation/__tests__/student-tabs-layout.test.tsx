import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { type ReactElement } from 'react';
import { Modal, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { onboardingRepository, type OnboardingProfile } from '@/api/domains/onboarding';
import StudentTabLayout from '@/app/(student)/_layout';
import { useSessionStore } from '@/api/session';
import Index from '@/app/index';
import { t } from '@/i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/navigation/BindGate', () => ({ BindGate: ({ children }: { children: unknown }) => children }));
let mockCount = 4;
let mockSelected = 'training';
const mockNavigate = jest.fn();
jest.mock('@/features/chat/open-coach-chat', () => ({ useOpenCoachChat: () => ({ totalUnread: mockCount }) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { StartupOverlayContext } = jest.requireActual<typeof import('@/navigation/startup-overlay')>('@/navigation/startup-overlay');
  const Tabs = ({ children, tabBar, initialRouteName }: { initialRouteName: string; children: ReactElement[]; tabBar: (props: object) => ReactElement }) => {
    const screens = React.Children.toArray(children) as ReactElement<{ name: string; options: object }>[];
    const intro = React.useContext(StartupOverlayContext) ? null : React.createElement('FirstIntro');
    return React.createElement('StudentTabs', { initialRouteName }, intro, tabBar({
      state: { index: screens.findIndex(s => s.props.name === mockSelected), routes: screens.map(screen => ({ key: screen.props.name, name: screen.props.name })) },
      descriptors: Object.fromEntries(screens.map(screen => [screen.props.name, { options: screen.props.options }])),
      insets: { bottom: 0, left: 0, right: 0, top: 0 }, navigation: { emit: () => ({ defaultPrevented: false }), navigate: mockNavigate },
    }));
  };
  Tabs.Screen = function Screen() { return null; };
  return { Tabs, Redirect: (props: object) => React.createElement('Redirect', props) };
});
let renderer: ReactTestRenderer;
const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
function StudentTabs({ blocked = false } = {}) {
  return <QueryClientProvider client={client}>
    <StartupOverlayContext.Provider value={blocked}><StudentTabLayout /></StartupOverlayContext.Provider>
  </QueryClientProvider>;
}
beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); jest.spyOn(onboardingRepository, 'get').mockResolvedValue(null); });
afterEach(() => { act(() => renderer?.unmount()); client.clear(); jest.restoreAllMocks(); });

test('cold start lands on training and coached tabs keep one unread badge, hidden while reading', async () => {
  useSessionStore.setState({ bootstrapped: true, status: 'authenticated', user: { id: 'student', role: 'coached_student', phone: '', created_at: '' } });
  await act(async () => { renderer = create(<Index />); });
  expect(renderer.root.findByType('Redirect' as never).props.href).toBe('/(student)/training');
  await act(async () => { renderer.update(<StudentTabs />); });
  expect(renderer.root.findByType('StudentTabs' as never).props.initialRouteName).toBe('training');
  const labels = () => renderer.root.findAll(node => node.props.accessibilityRole === 'tab', { deep: false }).map(n => n.props.accessibilityLabel);
  expect(labels()).toEqual([t('student.studentRootView.copy002'), t('student.coachTab.title'), t('student.studentRootView.copy003'), t('student.studentRootView.copy004')]);
  expect(renderer.root.findAllByType(Text).filter(n => n.props.children === 4)).toHaveLength(1);
  mockSelected = 'chat';
  await act(async () => { renderer.update(<StudentTabs />); });
  expect(renderer.root.findAllByType(Text).filter(n => n.props.children === 4)).toHaveLength(0);
  mockSelected = 'training';
  await act(async () => { useSessionStore.setState({ user: { id: 'self', role: 'self_train_student', phone: '', created_at: '' } }); });
  expect(labels()).toEqual([t('student.studentRootView.copy002'), t('student.studentRootView.copy003'), t('student.studentRootView.copy004')]);
});

test('the highlighted Growth tab returns from body weight to its menu', async () => {
  useSessionStore.setState({ user: { id: 'student', role: 'coached_student', phone: '', created_at: '' } });
  mockSelected = 'body-weight';
  await act(async () => { renderer = create(<StudentTabs />); });
  const tab = renderer.root.find(node => node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === t('student.studentRootView.copy003') && typeof node.props.onPress === 'function');
  expect(tab.props.accessibilityState.selected).toBe(true);
  act(() => tab.props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith('growth', undefined);
  mockSelected = 'training';
});

const intros = () => renderer.root.findAllByType('FirstIntro' as never);
const sheets = () => renderer.root.findAllByType(Modal);
function studentProfile(status: 'pending' | 'granted' | 'none') {
  return { injury_areas: ['knee'], injury_notes: null,
    injury_consent: { status, granted_at: null, notice_version: null } } as OnboardingProfile;
}
async function waitUntil(ready: () => boolean) {
  const deadline = Date.now() + 2000;
  while (!ready() && Date.now() < deadline) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  }
  expect(ready()).toBe(true);
}
async function mountStudent(blocked = false) {
  useSessionStore.setState({ user: { id: 'student', role: 'coached_student', phone: '', created_at: '' } });
  await act(async () => { renderer = create(<StudentTabs blocked={blocked} />); });
}

test('tab introductions wait for profile, seen flag and dismissal of the injury sheet', async () => {
  let finish!: (profile: OnboardingProfile) => void;
  jest.mocked(onboardingRepository.get).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  let read!: (seen: string | null) => void;
  jest.mocked(AsyncStorage.getItem).mockReturnValueOnce(new Promise(resolve => { read = resolve; }));
  await mountStudent();
  expect(intros()).toHaveLength(0);
  finish(studentProfile('pending'));
  await waitUntil(() => jest.mocked(AsyncStorage.getItem).mock.calls.length > 0);
  expect(intros()).toHaveLength(0);
  expect(sheets()).toHaveLength(0);
  await act(async () => read(null));
  expect(sheets()).toHaveLength(1);
  expect(intros()).toHaveLength(0);
  act(() => sheets()[0].props.onRequestClose());
  expect(sheets()).toHaveLength(0);
  expect(intros()).toHaveLength(1);
});

test.each(['granted', 'none', 'seen', 'request error', 'storage error'] as const)(
  'tab introductions proceed without an injury sheet on %s', async scenario => {
    if (scenario === 'request error') jest.mocked(onboardingRepository.get).mockRejectedValueOnce(new Error('offline'));
    else jest.mocked(onboardingRepository.get).mockResolvedValueOnce(
      studentProfile(scenario === 'granted' || scenario === 'none' ? scenario : 'pending'));
    if (scenario === 'seen') jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('1');
    if (scenario === 'storage error') jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('storage'));
    await mountStudent();
    await waitUntil(() => intros().length === 1);
    expect(sheets()).toHaveLength(0);
  });

test('parent overlay takes priority, then the injury sheet, then tab introductions', async () => {
  jest.mocked(onboardingRepository.get).mockResolvedValueOnce(studentProfile('pending'));
  await mountStudent(true);
  await waitUntil(() => jest.mocked(AsyncStorage.getItem).mock.calls.length > 0);
  expect(sheets()).toHaveLength(0);
  expect(intros()).toHaveLength(0);
  await act(async () => renderer.update(<StudentTabs blocked={false} />));
  expect(sheets()).toHaveLength(1);
  expect(intros()).toHaveLength(0);
});
