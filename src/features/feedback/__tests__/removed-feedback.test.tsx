import { afterEach, expect, jest, test } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { feedbackKeys, feedbackRepository } from '@/api/domains/feedback';
import { uploadsRepository } from '@/api/domains/uploads';
import { videoKeys } from '@/api/domains/videos';
import { videoMarkersRepository } from '@/api/domains/video-markers';
import { useSessionStore } from '@/api/session';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { FeedbackVideoPlayer } from '@/features/video-player/FeedbackVideoPlayer';
import { t } from '@/i18n';
import { FeedbackDetailScreen } from '../FeedbackDetailScreen';
import { FeedbackInboxScreen } from '../FeedbackInboxScreen';
import { FeedbackVideoCard } from '../FeedbackComponents';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({ feedbackId: 'f' }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-video', () => 'Video');
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: () => () => {} }));
const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  client.clear();
  useSessionStore.setState({ user: null });
  jest.restoreAllMocks();
});

test.each(['inbox', 'detail'])('removed feedback in %s keeps the student video and read path without exposing annotations', async screen => {
  useSessionStore.setState({ user: { id: 's', phone: null, role: 'coached_student', created_at: '' } });
  client.setQueryData(feedbackKeys.list('s'), { items: [{
    id: 'f', text: 'wire placeholder', removed: true, posted_at: '2026-11-30T12:00:00Z', read_at: null,
    video_id: 'v', video: { id: 'v', exercise_name: 'Squat', set_index: 0, weight_kg: null, reps: 5 },
  }] });
  client.setQueryData(videoKeys.list('s'), { videos: [] });
  const read = jest.spyOn(feedbackRepository, 'markRead').mockResolvedValue();
  jest.spyOn(uploadsRepository, 'url').mockResolvedValue({ url: 'https://example.test/video', expires_in: 900 });
  const markers = jest.spyOn(videoMarkersRepository, 'list').mockResolvedValue({ markers: [] });
  await act(async () => { view = create(<QueryClientProvider client={client}>{screen === 'inbox' ? <FeedbackInboxScreen /> : <FeedbackDetailScreen />}</QueryClientProvider>); });
  expect(view.root.findAllByType(Text).some(node => node.props.children === 'wire placeholder')).toBe(false);
  expect(view.root.findAllByType(Text).some(node => node.props.children === t('chat.removed'))).toBe(true);
  if (screen === 'inbox') {
    const entry = view.root.findAllByType(FeedbackPressable).find(row => row.findAllByType(Text).some(node => node.props.children === t('chat.removed')));
    expect(entry).toBeDefined();
    await act(async () => entry!.props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/(student)/feedback/[feedbackId]', params: { feedbackId: 'f' } });
  } else expect(read).toHaveBeenCalledWith('f');
  await act(async () => view.root.findByType(FeedbackVideoCard).props.play());
  expect(view.root.findByType(FeedbackVideoPlayer).props).toMatchObject({ videoId: 'v', url: 'https://example.test/video', markers: null });
  expect(markers).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledWith('f');
});
