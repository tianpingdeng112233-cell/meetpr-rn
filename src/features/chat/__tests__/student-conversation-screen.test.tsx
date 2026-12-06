import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { ApiError } from '@/api/client';
import { ChatMessageSchema, chatRepository, toSetRefWire, type ChatMessage } from '@/api/domains/chat';
import { planKeys } from '@/api/domains/plans';
import { FeedbackItemSchema } from '@/api/domains/feedback';
import { authenticatedRequest, useSessionStore } from '@/api/session';
import { dashboardPlanSeenKey } from '@/features/chat/plan-seen';
import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';
import { useVideoUploadStore } from '@/features/training/video-upload/store';
import { FeedbackVideoPlayer } from '@/features/video-player/FeedbackVideoPlayer';
import { setLocaleOverride, t } from '@/i18n';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { isValidElement, type ReactNode } from 'react';
import { Alert, AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { studentChatKeys, useOpenCoachChat } from '../open-coach-chat';
import { canonicalBody, displayFirstLine } from '../set-ref';
import { useSetRefStagingStore, type SetRefSendIntent } from '../set-ref-staging';
import { StudentConversationScreen } from '../StudentConversationScreen';


jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('react-native-video', () => 'Video');
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ navigate: mockNavigate, push: mockNavigate, back: jest.fn() }),
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));
jest.mock('@/api/session', () => ({
  ...jest.requireActual<typeof import('@/api/session')>('@/api/session'), authenticatedRequest: jest.fn(),
}));
jest.mock('@/api/domains/chat', () => ({
  ...jest.requireActual<typeof import('@/api/domains/chat')>('@/api/domains/chat'),
  chatRepository: { list: jest.fn(), messages: jest.fn(), send: jest.fn(), sendSetRef: jest.fn(), read: jest.fn(), open: jest.fn() },
}));
const studentId = '10000000-0000-4000-8000-000000000000';
const conversationId = '20000000-0000-4000-8000-000000000000';
const coachId = '30000000-0000-4000-8000-000000000000';
let renderer: ReactTestRenderer;
let client: QueryClient;
let feedbackItems: unknown[];
let boundCoach: unknown;
let plans: unknown[];
function textContent(value: ReactNode): string {
  if (Array.isArray(value)) return value.map(textContent).join('');
  if (isValidElement<{ children: ReactNode }>(value)) return textContent(value.props.children);
  return value == null ? '' : String(value);
}
const copy = () => renderer.root.findAllByType(Text).map(node => textContent(node.props.children));
async function waitForScreen(condition: () => boolean) {
  const deadline = Date.now() + 3000;
  while (!condition() && Date.now() < deadline) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  }
  expect(condition()).toBe(true);
}
function expectFeedbackBodyIsStatic(text: string) {
  let node = renderer.root.findAllByType(Text).find(item => item.props.children === text)!;
  expect(node).toBeDefined();
  while (node) {
    expect(node.props.onPress).toBeUndefined();
    expect(node.props.accessibilityRole).not.toBe('button');
    node = node.parent!;
  }
}
async function renderScreen() {
  await act(async () => { renderer = create(<QueryClientProvider client={client}><StudentConversationScreen coachId={coachId} conversationId={conversationId} coachName="Alex" /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
}
const initialAppState = AppState.currentState;
beforeEach(() => {
  jest.clearAllMocks();
  AppState.currentState = 'active';
  useSetRefStagingStore.setState({ intents: {} });
  feedbackItems = []; plans = [];
  boundCoach = { status: 'accepted', coach_id: coachId, coach_display_name: 'Alex' };
  setLocaleOverride('en');
  useSessionStore.setState({ user: { id: studentId, phone: '', role: 'coached_student', created_at: '2026-09-05T00:00:00Z' } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
  jest.mocked(authenticatedRequest).mockImplementation(async path => {
    if (path.endsWith('/plans') || path.endsWith('/plans?include_all=true')) return { plans } as never;
    if (path.startsWith('/plans/')) return { days: [] } as never;
    if (path.endsWith('/feedback')) return { items: feedbackItems } as never;
    if (path.endsWith('/videos')) return { videos: [] } as never;
    if (path.endsWith('/read')) return undefined as never;
    if (path.startsWith('/uploads/') && path.endsWith('/url')) return { url: 'https://video.example/play.mp4', expires_in: 600 } as never;
    if (path.endsWith('/markers')) return { markers: [{ id: 'marker', time_ms: 1200, note: 'Brace', annotation_url: null }] } as never;
    if (path === '/bind-requests/mine') return { bind_request: boundCoach } as never;
    throw new Error(`Unexpected request: ${path}`);
  });
  jest.mocked(chatRepository.list).mockResolvedValue({ conversations: [] });
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [], meta: { has_more: false } });
  jest.mocked(chatRepository.read).mockResolvedValue({ unread_count: 0, my_last_read: { message_id: 'm', seq: 2 } });
});
afterEach(() => {
  AppState.currentState = initialAppState;
  act(() => renderer?.unmount()); jest.restoreAllMocks(); client.clear(); useSessionStore.setState({ user: null }); setLocaleOverride(null);
});

test('empty conversation invites a message to the coach and displays the coach name without the old subtitle', async () => {
  await renderScreen();
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy014', ['Alex']));
  expect(copy()).toContain('Alex');
  expect(copy()).not.toContain('Feedback, messages and plan updates');
  expect(chatRepository.read).not.toHaveBeenCalled();
});

function message(id: string, seq: number, sender_id: string, body: string): ChatMessage {
  return { id, seq, sender_id, body, conversation_id: conversationId, kind: 'text', client_id: id, created_at: '2026-09-05T09:03:00Z' };
}
test('shows both sides and marks my bubble read when the coach read cursor covers it', async () => {
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [message('a', 1, coachId, 'Great work'), message('b', 2, studentId, 'Thank you')], meta: { has_more: false, other_last_read: { message_id: 'b', seq: 2 } } });
  await renderScreen();
  expect(copy()).toContain('Great work'); expect(copy()).toContain('Thank you');
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy016'));
  expect(copy()).not.toContain(t('student.studentBlackGoldChatView.copy002'));
  expect(chatRepository.read).toHaveBeenCalledWith(conversationId, 'b');
});

test('unread feedback body stays in chat without a detail navigation action', async () => {
  feedbackItems = [{ id: 'f', student_id: studentId, coach_id: coachId, day_date: null, plan_exercise_id: null, text: 'Keep your chest up', posted_at: '2026-09-05T09:04:00Z', read_at: null }];
  await renderScreen();
  expect(copy()).toContain('Keep your chest up');
  expect(renderer.root.findAllByProps({ testID: 'feedback-unread-f' }).length).toBeGreaterThan(0);
  expectFeedbackBodyIsStatic('Keep your chest up');
  expect(mockNavigate).not.toHaveBeenCalled();
});
async function layoutShortPlan(id: string, publishedAt: string) {
  const row = () => renderer.root.findAllByProps({ testID: `student-chat-item-plan-${id}.${publishedAt}` })[0];
  await waitForScreen(() => Boolean(row()));
  await act(async () => {
    const list = renderer.root.findByType(ScrollView);
    list.props.onLayout({ nativeEvent: { layout: { height: 400 } } });
    row().props.onLayout({ nativeEvent: { layout: { y: 18, height: 40 } } });
    list.props.onContentSizeChange(400, 400);
  });
  await waitForScreen(() => StyleSheet.flatten(renderer.root.findByType(ScrollView).props.style)?.opacity !== 0);
}
test('opening the new plan persists its seen signature and goes to Training', async () => {
  plans = [{ id: 'plan', status: 'published', published_at: '2026-09-05T08:00:00Z', created_at: '2026-09-01T08:00:00Z' }];
  await renderScreen();
  await layoutShortPlan('plan', '2026-09-05T08:00:00Z');
  const card = renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy020'));
  await act(async () => { await card.props.onPress(); });
  expect(await AsyncStorage.getItem(dashboardPlanSeenKey(studentId))).toBe(JSON.stringify({ planId: 'plan', publishedAt: '2026-09-05T08:00:00Z' }));
  expect(mockNavigate).toHaveBeenCalledWith('/(student)/training');
});

test('sending text clears the composer and shows the confirmed message', async () => {
  jest.mocked(chatRepository.send).mockResolvedValue({ message: message('sent', 3, studentId, 'Ready for tomorrow') });
  await renderScreen();
  await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('Ready for tomorrow'); });
  await act(async () => { await renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
  expect(renderer.root.findByType(TextInput).props.value).toBe('');
  expect(copy()).toContain('Ready for tomorrow');
  expect(chatRepository.send).toHaveBeenCalledWith(conversationId, 'Ready for tomorrow', expect.any(String));
});

test('failed sends retain their text and retry with the same idempotency key', async () => {
  jest.mocked(chatRepository.send).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ message: message('retry', 3, studentId, 'Try again') });
  await renderScreen();
  await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('Try again'); });
  await act(async () => { await renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy026'));
  const retryText = renderer.root.findAllByType(Text).find(node => node.props.children === t('student.studentBlackGoldChatView.copy026'))!;
  let button = retryText.parent!;
  while (!button.props.onPress) button = button.parent!;
  await act(async () => { await button.props.onPress(); });
  expect(chatRepository.send).toHaveBeenNthCalledWith(2, ...jest.mocked(chatRepository.send).mock.calls[0]);
  expect(copy()).not.toContain(t('student.studentBlackGoldChatView.copy026'));
});

test('initial load failure offers retry and can recover to the empty conversation', async () => {
  jest.mocked(chatRepository.messages).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ messages: [], meta: { has_more: false } });
  await renderScreen();
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy011'));
  await act(async () => { renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy013')).props.onPress(); });
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy014', ['Alex']));
});
test('reading the latest message updates the shared unread cache immediately', async () => {
  client.setQueryData(studentChatKeys.conversations(studentId), { conversations: [{ id: conversationId, unread_count: 3, other_party: { id: coachId, display_name: 'Alex' } }] });
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [message('b', 2, coachId, 'Hello')], meta: { has_more: false } });
  await renderScreen();
  expect(client.getQueryData(studentChatKeys.conversations(studentId))).toMatchObject({ conversations: [{ unread_count: 0 }] });
});
function HeaderProbe() {
  const chat = useOpenCoachChat(studentId);
  return <Pressable accessibilityLabel="open-coach" disabled={chat.isOpening} onPress={chat.openCoachChat}><Text>{chat.totalUnread}</Text></Pressable>;
}
test.each(['loaded', 'failed'] as const)('reading the published plan keeps it tappable and clears the badge with messages %s', async status => {
  if (status === 'failed') jest.mocked(chatRepository.messages).mockRejectedValue(new Error('offline'));
  await AsyncStorage.removeItem(dashboardPlanSeenKey(studentId));
  const publishedAt = '2026-11-15T08:00:00Z';
  plans = [{ id: 'plan-tab', status: 'published', published_at: publishedAt, created_at: publishedAt }];
  const tree = (coach: boolean) => <QueryClientProvider client={client}>
    <HeaderProbe />
    {coach && <StudentConversationScreen coachId={coachId} conversationId={conversationId} coachName="Alex" />}
  </QueryClientProvider>;
  await act(async () => { renderer = create(tree(false)); });
  await waitForScreen(() => copy().includes('1'));
  await act(async () => { renderer.update(tree(true)); });
  expect(await AsyncStorage.getItem(dashboardPlanSeenKey(studentId))).toBeNull();
  await layoutShortPlan('plan-tab', publishedAt);
  await waitForScreen(() => copy().includes('0'));
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('student.studentBlackGoldChatView.copy020') }).length).toBeGreaterThan(0);
  await act(async () => { renderer.update(tree(false)); });
  await waitForScreen(() => copy().includes('0'));
  expect(await AsyncStorage.getItem(dashboardPlanSeenKey(studentId))).toBe(JSON.stringify({ planId: 'plan-tab', publishedAt }));
});
test('a later publication received in the background remains unread until Coach returns to the foreground', async () => {
  AppState.currentState = 'background';
  const listeners = new Set<(state: AppStateStatus) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => { listeners.delete(listener); } };
  });
  await renderScreen();
  const publishedAt = '2026-11-15T10:00:00Z';
  const signature = JSON.stringify({ planId: 'late-plan', publishedAt });
  plans = [{ id: 'late-plan', status: 'published', published_at: publishedAt, created_at: publishedAt }];
  await act(async () => { await client.invalidateQueries({ queryKey: planKeys.list(studentId) }); });
  await waitForScreen(() => renderer.root.findAllByProps({ accessibilityLabel: t('student.studentBlackGoldChatView.copy020') }).length > 0);
  await layoutShortPlan('late-plan', publishedAt);
  expect(await AsyncStorage.getItem(dashboardPlanSeenKey(studentId))).not.toBe(signature);
  AppState.currentState = 'active';
  await act(async () => { for (const listener of [...listeners]) listener('active'); });
  expect(await AsyncStorage.getItem(dashboardPlanSeenKey(studentId))).toBe(signature);
});
test('header opens the bound coach once and navigates with conversation ID and name', async () => {
  jest.mocked(chatRepository.open).mockResolvedValue({ conversation: { id: conversationId, other_party: { id: coachId, display_name: 'Alex' }, unread_count: 0 } });
  await act(async () => { renderer = create(<QueryClientProvider client={client}><HeaderProbe /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  const button = renderer.root.findAllByProps({ accessibilityLabel: 'open-coach' })[0];
  await act(async () => { await Promise.all([button.props.onPress(), button.props.onPress()]); });
  expect(chatRepository.open).toHaveBeenCalledTimes(1);
  expect(chatRepository.open).toHaveBeenCalledWith(coachId);
  expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/(student)/chat', params: { conversationId, coachName: 'Alex' } });
});
test('the visible history sentinel requests older messages without discarding the loaded page', async () => {
  jest.mocked(chatRepository.messages)
    .mockResolvedValueOnce({ messages: [message('new', 5, coachId, 'Latest')], meta: { has_more: true } })
    .mockResolvedValue({ messages: [message('old', 4, coachId, 'Earlier')], meta: { has_more: false } });
  await renderScreen();
  await act(async () => { renderer.root.findByType(ScrollView).props.onScrollBeginDrag(); renderer.root.findByType(ScrollView).props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 400 }, contentSize: { height: 1000 } } }); });
  expect(chatRepository.messages).toHaveBeenCalledWith(conversationId, { before_seq: 5 });
  expect(copy()).toContain('Latest'); expect(copy()).toContain('Earlier');
});
test('valid training shares render their metrics and note, invalid snapshots fall back to ordinary text', async () => {
  const valid = ChatMessageSchema.parse({ ...message(studentId, 1, studentId, '[训练分享] Squat 第2组/3 100.5kg×5 @RPE8.5 (2026-09-05)\nKeep the tempo'), kind: 'set_ref', set_ref: { v: 1, source: 'logged', exercise_name: 'Squat', set_number: 2, set_total: 3, weight_kg: '100.5', reps: 5, reps_max: null, rpe: '8.5', day_date: '2026-09-05', set_log_id: studentId, plan_set_id: null } });
  const invalid = ChatMessageSchema.parse({ ...message(coachId, 2, coachId, 'broken'), kind: 'set_ref', set_ref: { v: 3 } });
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [valid, invalid], meta: { has_more: false } });
  await renderScreen();
  expect(copy()).toEqual(expect.arrayContaining(['Squat', 'Set 2 of 3 · 100.5kg × 5 · RPE 8.5', 'Keep the tempo', 'broken']));
});

test('feedback becomes read only when at least 55 percent of its height is visible, once per card', async () => {
  feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, text: 'Visible feedback', posted_at: '2026-09-05T09:04:00Z', read_at: null }];
  await renderScreen();
  const scrollView = renderer.root.findByType(ScrollView);
  await act(async () => {
    scrollView.props.onLayout({ nativeEvent: { layout: { height: 200 } } });
    renderer.root.findAllByProps({ testID: `student-chat-item-feedback-${coachId}` })[0].props.onLayout({ nativeEvent: { layout: { y: 0, height: 400 } } });
    scrollView.props.onContentSizeChange(400, 418);
    await new Promise(resolve => setTimeout(resolve, 30));
  });
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === `/feedback/${coachId}/read`)).toHaveLength(0);
  await act(async () => { scrollView.props.onScroll({ nativeEvent: { contentOffset: { y: 218 }, layoutMeasurement: { height: 200 }, contentSize: { height: 418 } } }); });
  await act(async () => { scrollView.props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 220 }, contentSize: { height: 400 } } }); });
  await act(async () => { scrollView.props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 240 }, contentSize: { height: 400 } } }); });
  expect(jest.mocked(authenticatedRequest).mock.calls.filter(([path]) => path === `/feedback/${coachId}/read`)).toHaveLength(1);
});

test('revisiting visible video feedback retries a failed receipt before clearing its unread badge', async () => {
  feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, video_id: studentId,
    text: 'Brace', posted_at: '2026-09-05T09:04:00Z', read_at: null }];
  const path = `/feedback/${coachId}/read`;
  const request = jest.mocked(authenticatedRequest);
  const defaultRequest = request.getMockImplementation()!;
  let attempted = false;
  request.mockImplementation(async (url, options) => {
    if (url === path && !attempted) { attempted = true; throw new Error('offline'); }
    return defaultRequest(url, options);
  });
  await renderScreen();
  const view = renderer.root.findByType(ScrollView);
  const scroll = (y: number) => view.props.onScroll({ nativeEvent: {
    contentOffset: { y }, layoutMeasurement: { height: 400 }, contentSize: { height: 900 },
  } });
  await act(async () => {
    renderer.root.findAllByProps({ testID: `student-chat-item-feedback-${coachId}` })[0].props.onLayout({ nativeEvent: { layout: { y: 400, height: 200 } } });
    view.props.onScrollBeginDrag();
    scroll(300);
  });
  expect(attempted).toBe(true);
  await act(async () => { scroll(0); scroll(300); });
  await waitForScreen(() => renderer.root.findAllByProps({ testID: `feedback-unread-${coachId}` }).length === 0);
});
test('opening a long coach conversation only reveals history at its initial reading position', async () => {
  const history = Array.from({ length: 32 }, (_, i) => message(String(i + 1).padStart(2, '0'), i + 1, coachId, `Message ${i + 1}`));
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: history, meta: { has_more: false } });
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
  await renderScreen();
  const list = () => renderer.root.findByType(ScrollView);
  const visible = () => StyleSheet.flatten(list().props.style)?.opacity !== 0;
  expect(visible()).toBe(false);
  await act(async () => {
    list().props.onLayout({ nativeEvent: { layout: { height: 400 } } });
    renderer.root.findAllByProps({ testID: 'student-chat-item-message-32' })[0].props.onLayout({
      nativeEvent: { layout: { y: 1810, height: 172 } },
    });
    list().props.onContentSizeChange(400, 2000);
  });
  await waitForScreen(() => scrollTo.mock.calls.some(([options]) => typeof options === 'object' && options?.y === 1600));
  expect(visible()).toBe(false);
  await act(async () => {
    list().props.onScroll({ nativeEvent: { contentOffset: { y: 1600 }, layoutMeasurement: { height: 400 }, contentSize: { height: 2000 } } });
  });
  expect(visible()).toBe(true);
});

test('initial scroll aligns the first unread feedback bottom, and prepending history preserves the visible message', async () => {
  // This renderer test supplies layout explicitly, then advances the frame.
  // Keep host timers from running RAF between the render and its layout events.
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(callback => { frames.set(++nextFrame, callback); return nextFrame; });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(id => { if (id != null) frames.delete(id); });
  const flushFrame = async () => {
    await act(async () => {
      const callbacks = [...frames.values()]; frames.clear();
      callbacks.forEach(callback => callback(0));
    });
  };
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
  feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, text: 'Anchor', posted_at: '2026-09-05T09:04:00Z', read_at: null }];
  jest.mocked(chatRepository.messages).mockResolvedValueOnce({ messages: [message('new', 5, coachId, 'Latest')], meta: { has_more: true } })
    .mockResolvedValue({ messages: [message('old', 4, coachId, 'Earlier')], meta: { has_more: false } });
  await renderScreen();
  const view = () => renderer.root.findByType(ScrollView);
  const layout = (id: string, y: number, height: number) => renderer.root.findAllByProps({ testID: `student-chat-item-${id}` })[0].props.onLayout({ nativeEvent: { layout: { y, height } } });
  await act(async () => {
    view().props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 400 }, contentSize: { height: 1100 } } });
    view().props.onLayout({ nativeEvent: { layout: { height: 400 } } });
    layout('message-new', 80, 100); layout(`feedback-${coachId}`, 700, 200);
    view().props.onContentSizeChange(400, 1100);
  });
  await flushFrame();
  expect(scrollTo).toHaveBeenCalledWith({ y: 518, animated: false });
  await act(async () => { view().props.onScroll({ nativeEvent: { contentOffset: { y: 518 }, layoutMeasurement: { height: 400 }, contentSize: { height: 1100 } } }); });
  // Keyboard and accessibility scrolling can reach the history sentinel without a touch drag.
  await act(async () => { view().props.onScroll({ nativeEvent: { contentOffset: { y: 30 }, layoutMeasurement: { height: 400 }, contentSize: { height: 1100 } } }); });
  await act(async () => {
    layout('message-old', 80, 150); layout('message-new', 240, 100); layout(`feedback-${coachId}`, 860, 200);
    view().props.onContentSizeChange(400, 1260);
  });
  await flushFrame();
  expect(scrollTo).toHaveBeenLastCalledWith({ y: 190, animated: false });
  scrollTo.mockRestore();
});

test('header counts the unseen plan plus feedback plus only the bound coach conversation', async () => {
  plans = [{ id: 'plan-count', status: 'published', published_at: '2026-09-05T08:00:00Z', created_at: '2026-09-01T08:00:00Z' }];
  feedbackItems = [{ id: 'unread', read_at: null }];
  jest.mocked(chatRepository.list).mockResolvedValue({ conversations: [
    { id: conversationId, other_party: { id: coachId, display_name: 'Alex' }, unread_count: 4 },
    { id: 'unrelated', other_party: { id: 'someone-else', display_name: 'Other' }, unread_count: 99 },
  ] });
  await act(async () => { renderer = create(<QueryClientProvider client={client}><HeaderProbe /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(copy()).toContain('6');
});

test.each(['noCoach', 'binding', 'network'] as const)('opening failure %s uses the matching iOS alert', async kind => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  if (kind === 'noCoach') boundCoach = null;
  else jest.mocked(chatRepository.open).mockRejectedValue(kind === 'binding' ? new ApiError('backend', 'Binding required', { status: 403, envelope: { error: 'CHAT_BIND_REQUIRED' } }) : new Error('offline'));
  await act(async () => { renderer = create(<QueryClientProvider client={client}><HeaderProbe /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  await act(async () => { await renderer.root.findAllByProps({ accessibilityLabel: 'open-coach' })[0].props.onPress(); });
  expect(alert).toHaveBeenCalledWith(
    t(kind === 'noCoach' ? 'student.studentNotificationComponents.copy001' : kind === 'binding' ? 'student.studentNotificationComponents.copy003' : 'student.studentNotificationComponents.copy005'),
    t(kind === 'noCoach' ? 'student.studentNotificationComponents.copy002' : kind === 'binding' ? 'student.studentNotificationComponents.copy004' : 'student.studentNotificationComponents.copy006'),
    [{ text: t('student.studentNotificationComponents.copy007') }],
  );
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('returning to foreground drains all incremental pages and reads their latest sequence', async () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => { listeners.push(listener); return { remove: jest.fn() }; });
  jest.mocked(chatRepository.messages).mockResolvedValueOnce({ messages: [message('first', 1, coachId, 'First')], meta: { has_more: false } })
    .mockResolvedValueOnce({ messages: [message('second', 2, coachId, 'Second')], meta: { has_more: true } })
    .mockResolvedValueOnce({ messages: [message('third', 3, coachId, 'Third')], meta: { has_more: false } });
  await renderScreen();
  await act(async () => { listeners.forEach(listener => listener('active')); });
  expect(chatRepository.messages).toHaveBeenNthCalledWith(2, conversationId, { since_seq: 1 });
  expect(chatRepository.messages).toHaveBeenNthCalledWith(3, conversationId, { since_seq: 2 });
  expect(chatRepository.read).toHaveBeenLastCalledWith(conversationId, 'third');
  expect(copy()).toEqual(expect.arrayContaining(['First', 'Second', 'Third']));
});

test('one cover tap opens the player with coach markers while the feedback body stays static', async () => {
  feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, video_id: studentId, text: 'Watch your brace', posted_at: '2026-09-05T09:04:00Z', read_at: null }];
  await renderScreen();
  expectFeedbackBodyIsStatic('Watch your brace');
  expect(copy()).not.toContain('—:—');
  expect(renderer.root.findAllByProps({ testID: 'chat.videoDuration' })).toHaveLength(0);
  await act(async () => { await renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') })[0].props.onPress(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  const player = renderer.root.findByType(FeedbackVideoPlayer);
  expect(player.props.url).toBe('https://video.example/play.mp4');
  expect(player.props.markers).toEqual([{ id: 'marker', timeMs: 1200, note: 'Brace', annotationURL: null }]);
  expect(player.props.badge).toBeUndefined();
  expect(player.props.videoId).toBe(studentId);
  expect(mockNavigate).not.toHaveBeenCalled();
  act(() => player.props.onClose());
  expect(renderer.root.findAllByType(FeedbackVideoPlayer)).toHaveLength(0);
  expect(copy()).toContain('Watch your brace');
});

test('a Global feedback chat card and its player keep the embedded English exercise name', async () => {
  feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, video_id: studentId,
    text: 'QA feedback', posted_at: '2026-09-22T06:22:45Z', read_at: null,
    video: { id: studentId, exercise_name: '竞技深蹲', exercise_name_en: 'Competition Squat', set_index: 0, weight_kg: '80.00', reps: 5, rpe: '7.0' } }];
  await renderScreen();
  expect(copy()).toEqual(expect.arrayContaining([expect.stringContaining('My Competition Squat · Set 1')]));
  await act(async () => { await renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') })[0].props.onPress(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(renderer.root.findByType(FeedbackVideoPlayer).props.badge).toMatchObject({ exerciseName: 'Competition Squat', setOrdinal: 1 });
});

test.each([null, { id: coachId, exercise_name: 'Other clip', set_index: 0 }])('explicit unavailable feedback metadata does not offer another playback: %p', async video => {
  feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, video_id: studentId,
    text: 'QA feedback', posted_at: '2026-09-22T06:22:45Z', read_at: null, video }];
  await renderScreen();
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') })).toHaveLength(0);
  expect(copy()).toContain(t('student.feedbackDetailView.copy009'));
});

const staged: SetRefSendIntent = { conversationId, clientId: 'staged-id', setRef: { v: 1, source: 'logged', exerciseName: 'Squat', setNumber: 1, weightKg: '80', reps: 5, rpe: '8', dayDate: '2026-09-05', setLogId: studentId }, body: '', video: null };
test('staged composer accepts an optional note, sends the canonical body and clears on success', async () => {
  useSetRefStagingStore.getState().stage(staged);
  jest.mocked(chatRepository.sendSetRef).mockResolvedValue({ message: { ...message('sent-set', 3, studentId, canonicalBody(staged.setRef, 'Why?')), set_ref: staged.setRef } });
  await renderScreen();
  expect(copy()).toContain(displayFirstLine(staged.setRef));
  expect(renderer.root.findByType(TextInput).props.placeholder).toBe(t('student.studentBlackGoldChatView.copy009'));
  const sendButton = () => renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007'));
  expect(sendButton().props.disabled).toBe(false);
  await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('Why?'); });
  await act(async () => { await sendButton().props.onPress(); });
  expect(chatRepository.sendSetRef).toHaveBeenCalledWith(conversationId, { body: canonicalBody(staged.setRef, 'Why?'), clientID: 'staged-id', setRef: staged.setRef });
  expect(useSetRefStagingStore.getState().intents[conversationId]).toBeUndefined();
  expect(renderer.root.findByType(TextInput).props.value).toBe('');
});

test('uploading share waits, then sends the selected video; HTTP retries keep body and client id', async () => {
  const video = { state: 'uploading' as const, recordKey: `${studentId}:set`, createdAt: 10, attachmentId: null };
  useVideoUploadStore.setState({ records: { [video.recordKey]: { ...EMPTY_VIDEO_UPLOAD, createdAt: 10, status: 'pending', setLogId: studentId } } });
  useSetRefStagingStore.getState().stage({ ...staged, video });
  jest.mocked(chatRepository.sendSetRef).mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ message: message('sent-video', 3, studentId, canonicalBody(staged.setRef)) });
  await renderScreen();
  await act(async () => { void renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
  expect(chatRepository.sendSetRef).not.toHaveBeenCalled();
  await act(async () => { useVideoUploadStore.setState({ records: { [video.recordKey]: { ...EMPTY_VIDEO_UPLOAD, createdAt: 10, status: 'uploaded', setLogId: studentId, attachmentId: coachId } } }); });
  expect(chatRepository.sendSetRef).toHaveBeenCalledWith(conversationId, { body: canonicalBody(staged.setRef), clientID: staged.clientId, setRef: staged.setRef, videoId: coachId });
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy026'));
  await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('A new unsent note'); useVideoUploadStore.setState({ records: {} }); });
  const retryText = renderer.root.findAllByType(Text).find(node => node.props.children === t('student.studentBlackGoldChatView.copy026'))!;
  let retry = retryText.parent!; while (!retry.props.onPress) retry = retry.parent!;
  await act(async () => { await retry.props.onPress(); });
  expect(chatRepository.sendSetRef).toHaveBeenNthCalledWith(2, ...jest.mocked(chatRepository.sendSetRef).mock.calls[0]);
  expect(renderer.root.findByType(TextInput).props.value).toBe('A new unsent note');
  expect(useSetRefStagingStore.getState().intents[conversationId]).toBeUndefined();
});
test.each(['failed', 'removed', 'replaced'] as const)('waiting upload %s never sends a wrong video and can be discarded', async outcome => {
  const recordKey = `${studentId}:set`;
  useVideoUploadStore.setState({ records: { [recordKey]: { ...EMPTY_VIDEO_UPLOAD, createdAt: 10, status: 'uploading', setLogId: studentId, attachmentId: coachId } } });
  useSetRefStagingStore.getState().stage({ ...staged, video: { state: 'uploading', recordKey, createdAt: 10, attachmentId: coachId } });
  await renderScreen();
  await act(async () => { void renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
  await act(async () => { useVideoUploadStore.setState({ records: outcome === 'removed' ? {} : { [recordKey]: { ...EMPTY_VIDEO_UPLOAD, createdAt: outcome === 'replaced' ? 20 : 10, status: outcome === 'failed' ? 'failed' : 'uploaded', attachmentId: outcome === 'failed' ? coachId : studentId } } }); });
  expect(chatRepository.sendSetRef).not.toHaveBeenCalled();
  expect(copy()).toContain(t(outcome === 'failed' ? 'chat.videoFailed' : 'chat.videoUnavailable'));
  await act(async () => { renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy004')).props.onPress(); });
  expect(useSetRefStagingStore.getState().intents[conversationId]).toBeUndefined();
});
test('oversized staged body disables sending and shows the canonical-inclusive UTF-16 count', async () => {
  useSetRefStagingStore.getState().stage(staged);
  await renderScreen();
  await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('😀'.repeat(2000)); });
  expect(renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.disabled).toBe(true);
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy005'));
  expect(copy()).toContain(`${canonicalBody(staged.setRef, '😀'.repeat(2000)).length}/4000`);
});

test('an upload session can renew its remote attachment id without replacing the selected local video', async () => {
  const recordKey = `${studentId}:set`;
  useVideoUploadStore.setState({ records: { [recordKey]: { ...EMPTY_VIDEO_UPLOAD, createdAt: 10, status: 'uploading', attachmentId: coachId } } });
  useSetRefStagingStore.getState().stage({ ...staged, video: { state: 'uploading', recordKey, createdAt: 10, attachmentId: coachId } });
  jest.mocked(chatRepository.sendSetRef).mockResolvedValue({ message: message('renewed', 3, studentId, canonicalBody(staged.setRef)) });
  await renderScreen();
  await act(async () => { void renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
  await act(async () => { useVideoUploadStore.setState({ records: { [recordKey]: { ...EMPTY_VIDEO_UPLOAD, createdAt: 10, status: 'uploaded', attachmentId: studentId } } }); });
  expect(chatRepository.sendSetRef).toHaveBeenCalledWith(conversationId, expect.objectContaining({ videoId: studentId }));
});

test('poll acknowledgement clears a staged send whose HTTP response was lost', async () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => { listeners.push(listener); return { remove: jest.fn() }; });
  useSetRefStagingStore.getState().stage(staged);
  jest.mocked(chatRepository.sendSetRef).mockRejectedValue(new Error('response lost'));
  await renderScreen();
  await act(async () => { await renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [{ ...message('ack', 3, studentId, canonicalBody(staged.setRef)), client_id: staged.clientId, set_ref: staged.setRef }], meta: { has_more: false } });
  await act(async () => { listeners.forEach(listener => listener('active')); });
  expect(useSetRefStagingStore.getState().intents[conversationId]).toBeUndefined();
  expect(copy()).not.toContain(t('student.studentBlackGoldChatView.copy026'));
});

test.each(['', '   '])('a coach without a display name renders a localized fallback (%j)', async coachName => {
  jest.mocked(chatRepository.list).mockResolvedValue({ conversations: [
    { id: conversationId, other_party: { id: coachId, display_name: '   ' }, unread_count: 0 },
  ] });
  await act(async () => { renderer = create(<QueryClientProvider client={client}><StudentConversationScreen coachId={coachId} conversationId={conversationId} coachName={coachName} /></QueryClientProvider>); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
  expect(copy()).toContain(t('student.studentBlackGoldChatView.copy014', [t('student.dashboardView.copy003')]));
  expect(renderer.root.findAllByType(Text).some(node => node.props.children === t('student.dashboardView.copy003'))).toBe(true);
});


test('time separators include pending sends and collapse the old first separator when history arrives', async () => {
  setLocaleOverride('zh');
  const first = { ...message('recent', 2, 'other', 'Recent'), created_at: '2026-11-06T19:00:00' };
  const next = { ...message('next', 3, 'other', 'Next'), created_at: '2026-11-06T19:05:00' };
  jest.mocked(chatRepository.messages).mockResolvedValueOnce({ messages: [first, next], meta: { has_more: true } })
    .mockResolvedValue({ messages: [{ ...message('older', 1, 'other', 'Older'), created_at: '2026-11-06T18:59:00' }], meta: { has_more: false } });
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'requestAnimationFrame'] });
  jest.setSystemTime(new Date('2026-11-06T19:15:00'));
  try {
    await renderScreen();
    expect(copy()).toContain('19:00');
    expect(copy()).toContain('19:05');
    await act(async () => {
      const scroll = renderer.root.findByType(ScrollView);
      scroll.props.onScrollBeginDrag();
      scroll.props.onScroll({ nativeEvent: { contentOffset: { y: 0 }, layoutMeasurement: { height: 400 }, contentSize: { height: 900 } } });
    });
    expect(copy()).toContain('18:59');
    expect(copy()).not.toContain('19:00');
    expect(copy().filter(value => value === '19:05')).toHaveLength(1);
    let complete!: (result: { message: ChatMessage }) => void;
    jest.mocked(chatRepository.send).mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('Pending message'); });
    await act(async () => { void renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
    expect(copy()).toContain('19:15');
    expect(copy()).toContain('Pending message');
    await act(async () => { complete({ message: { ...message('sent', 4, studentId, 'Pending message'), created_at: '2026-11-06T19:15:01' } }); });
    expect(copy().filter(value => value === '19:15')).toHaveLength(1);
    expect(copy().filter(value => value === 'Pending message')).toHaveLength(1);
  } finally { jest.useRealTimers(); }
});


test('a loaded portrait feedback poster uses a left-aligned 240dp cover and remembers it on reentry', async () => {
  const videoId = '40000000-0000-4000-8000-000000000001';
  feedbackItems = [FeedbackItemSchema.parse({ id: coachId, student_id: studentId, coach_id: coachId, video_id: videoId,
    day_date: null, plan_exercise_id: null, text: 'Watch your brace', posted_at: '2026-11-06T09:04:00Z', read_at: null,
    video: { id: videoId, poster_url: 'https://video.example/portrait.jpg', duration_seconds: 65,
      exercise_name: 'Very long low bar squat exercise name', set_index: 2 } })];
  await renderScreen();
  const cover = () => renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') })[0];
  const coverStyle = () => StyleSheet.flatten(cover().props.style);
  expect(coverStyle().height).toBe(150);
  await act(async () => { renderer.root.findByType(Image).props.onLoad({ source: { width: 900, height: 1200 } }); });
  expect(coverStyle()).toMatchObject({ height: 240, width: 180, alignSelf: 'flex-start' });
  const label = renderer.root.findAllByType(Text).find(node => textContent(node.props.children).includes('Very long low bar'))!;
  // B3 moves the exercise label into the secondary header above the cover.
  expect(textContent(label.props.children)).toContain(t('student.studentBlackGoldChatView.copy022'));
  expect(StyleSheet.flatten(label.props.style).fontSize).toBe(12);
  expect(copy()).toContain('1:05');
  await act(async () => { renderer.unmount(); });
  await renderScreen();
  expect(coverStyle()).toMatchObject({ height: 240, width: 180 });
  // Signed URL renewal still refers to the same video; the first render must retain its ratio.
  feedbackItems = feedbackItems.map(item => {
    const feedback = FeedbackItemSchema.parse(item);
    return { ...feedback, video: { ...feedback.video, poster_url: 'https://video.example/portrait.jpg?renewed' } };
  });
  await act(async () => { await client.invalidateQueries({ queryKey: ['feedback', studentId] }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(renderer.root.findByType(Image).props.source.uri).toContain('?renewed');
  expect(coverStyle()).toMatchObject({ height: 240, width: 180 });
  await act(async () => { renderer.root.findByType(Image).props.onError({ error: '403' }); });
  expect(coverStyle().height).toBe(150);
  expect(renderer.root.findAllByType(Image)).toHaveLength(0);
  // Removing the poster must also ignore the remembered dimensions.
  feedbackItems = feedbackItems.map(item => {
    const feedback = FeedbackItemSchema.parse(item);
    return { ...feedback, video: { ...feedback.video, poster_url: null } };
  });
  await act(async () => { await client.invalidateQueries({ queryKey: ['feedback', studentId] }); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(coverStyle().height).toBe(150);
});

test.each(['feedback', 'shared set'])('%s video uses wire poster and duration, falls back on failure, and accepts a refreshed URL', async kind => {
  const poster = 'https://video.example/poster.jpg?signature=first';
  const renderCard = (posterURL: string | null, duration: number | null) => {
    if (kind === 'feedback') {
      feedbackItems = [FeedbackItemSchema.parse({ id: coachId, student_id: studentId, coach_id: coachId, video_id: studentId,
        day_date: null, plan_exercise_id: null, text: 'Watch your brace', posted_at: '2026-11-06T09:04:00Z', read_at: null,
        video: { id: studentId, poster_url: posterURL, duration_seconds: duration } })];
    } else {
      const wire = toSetRefWire(staged.setRef);
      jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [ChatMessageSchema.parse({
        ...message(coachId, 1, studentId, canonicalBody(staged.setRef)), set_ref: wire,
        video_url: 'https://video.example/play.mp4', poster_url: posterURL, duration_seconds: duration,
      })], meta: { has_more: false } });
    }
  };
  renderCard(poster, 65);
  await renderScreen();
  const image = () => renderer.root.findByType(Image);
  expect(image().props.source).toEqual({ uri: poster });
  expect(image().props.contentFit).toBe('cover');
  expect(image().props.cachePolicy).toBe('memory-disk');
  expect(copy()).toContain('1:05');
  await act(async () => { image().props.onError({ error: '403' }); });
  expect(renderer.root.findAllByType(Image)).toHaveLength(0);
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') }).length).toBeGreaterThan(0);
  expect(copy()).not.toContain('403');
  // A newly fetched signed URL gets a fresh image request, without retaining the failed state.
  renderCard(poster + '-renewed', 65);
  if (kind === 'feedback') {
    await act(async () => { await client.invalidateQueries({ queryKey: ['feedback', studentId] }); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  } else {
    await act(async () => { await renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') })[0].props.onPress(); });
  }
  expect(image().props.source).toEqual({ uri: poster + '-renewed' });
});

test.each(['feedback', 'shared set'])('%s video with no poster or duration keeps playback and hides the badge', async kind => {
  if (kind === 'feedback') feedbackItems = [{ id: coachId, student_id: studentId, coach_id: coachId, video_id: studentId,
    text: 'Older feedback', posted_at: '2026-11-06T09:04:00Z', read_at: null,
    video: { id: studentId, exercise_name: null, set_index: null, weight_kg: null, reps: null, poster_url: null, duration_seconds: null } }];
  else jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [{ ...message('share', 1, studentId, canonicalBody(staged.setRef)),
    set_ref: staged.setRef, video_url: 'https://video.example/play.mp4' }], meta: { has_more: false } });
  await renderScreen();
  expect(renderer.root.findAllByType(Image)).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'chat.videoDuration' })).toHaveLength(0);
  expect(copy()).not.toContain('—:—');
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('chat.playVideo') }).length).toBeGreaterThan(0);
});


test.each([
  ['2026-11-06T19:04:59', '2026-11-06T19:05:01', false],
  ['2026-11-06T19:05:01', '2026-11-06T19:04:59', true],
])('acknowledging a send at %s keeps its group when the server clock crosses five minutes', async (localTime, serverTime, separate) => {
  setLocaleOverride('zh');
  const first = { ...message('first', 1, 'other', 'First'), created_at: '2026-11-06T19:00:00' };
  jest.mocked(chatRepository.messages).mockResolvedValue({ messages: [first], meta: { has_more: false } });
  jest.useFakeTimers({ doNotFake: ['setTimeout', 'setImmediate', 'requestAnimationFrame'] });
  jest.setSystemTime(new Date(localTime));
  let complete!: (result: { message: ChatMessage }) => void;
  jest.mocked(chatRepository.send).mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  const times = () => copy().filter(value => /^19:\d{2}$/.test(value));
  try {
    await renderScreen();
    await act(async () => { renderer.root.findByType(TextInput).props.onChangeText('Boundary send'); });
    await act(async () => { void renderer.root.find(node => typeof node.props.onPress === 'function' && node.props.accessibilityLabel === t('student.studentBlackGoldChatView.copy007')).props.onPress(); });
    expect(times()).toHaveLength(separate ? 2 : 1);
    await act(async () => { complete({ message: { ...message('sent', 2, studentId, 'Boundary send'),
      client_id: jest.mocked(chatRepository.send).mock.calls[0][2], created_at: serverTime } }); });
    expect(times()).toHaveLength(separate ? 2 : 1);
    if (separate) expect(times()).toEqual(['19:00', '19:04']);
  } finally { jest.useRealTimers(); }
});

test('113 Coach composer adds standalone video alongside camera and set sharing and keeps its draft', async () => {
  await renderScreen();
  await act(async () => renderer.root.findByType(TextInput).props.onChangeText('Keep this draft'));
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('student.coachTab.add'))[0].props.onPress());
  expect(copy()).toContain(t('student.coachTab.takePhoto'));
  expect(copy()).toContain(t('chat.chooseVideo'));
  expect(copy()).toContain(t('student.coachTab.shareVideo'));
  expect(renderer.root.findByType(TextInput).props.value).toBe('Keep this draft');
});


test('video picker remains available when the auxiliary conversation list fails', async () => {
  jest.mocked(chatRepository.list).mockRejectedValue(new Error('List offline'));
  const pick = jest.spyOn(ImagePicker, 'launchImageLibraryAsync').mockResolvedValue({ canceled: true, assets: null });
  await renderScreen();
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('student.coachTab.add'))[0].props.onPress());
  await act(async () => renderer.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('chat.chooseVideo'))[0].props.onPress());
  expect(pick).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['videos'], allowsMultipleSelection: false }));
});
