import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Path } from 'react-native-svg';
import { saveSpeed } from '../vbt/storage';
import { SetVideoCamera } from '../video-upload/SetVideoCamera';
import { CompletedSetVideo, CompletedVideoReplayProvider } from '../video-upload/CompletedVideoReplay';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Video from 'react-native-video';
import { Alert, Dimensions, Modal, StyleSheet, Text, View } from 'react-native';
import { videosRepository, type StudentVideo } from '@/api/domains/videos';
import { uploadsRepository } from '@/api/domains/uploads';
import { feedbackRepository } from '@/api/domains/feedback';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { resolveColors } from '@/design';
import { ColorSchemeProvider } from '@/design/theme';
import { day, set } from '@/domain/plan/test-fixtures';
import type { SetLog } from '@/api/domains/sets';
import { setLocaleOverride, t } from '@/i18n';
import { AllDayBody, useAllDayEditor } from '../AllDayBody';
import { buildAllDaySheet } from '../all-day-sheet';
import { VideoAttachmentControls } from '../video-upload/VideoAttachmentControls';
import { videoUploadManager } from '../video-upload/manager';
import { EMPTY_VIDEO_UPLOAD } from '../video-upload/model';
import { hydrateRemoteVideoAttachments, flushVideoUploads, resetVideoUploadStoreForTests, useVideoUploadStore } from '../video-upload/store';

jest.mock('../constants', () => ({ ...jest.requireActual<object>('../constants'), VBT_ENABLED: false }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('expo-media-library', () => ({}));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
let mockFileSize = 12;
let mockUnavailable: string | undefined;
const mockResults = new Map<string, string>();
jest.mock('expo-file-system', () => ({ Paths: { document: { uri: 'file:///documents/' }, cache: { uri: 'file:///cache/' } }, File: class {
  uri: string; name?: string;
  constructor(path: string, name?: string) { this.name = name; this.uri = name ? 'file:///documents/' + name : path; }
  get exists() { return this.name ? mockResults.has(this.name) : this.uri !== mockUnavailable; }
  size = mockFileSize;
  write(value: string) { mockResults.set(this.name!, value); }
  async text() { return mockResults.get(this.name!); }
} }));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: unknown }>('react-native-safe-area-context/jest/mock').default);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

const exercise = { id: 'exercise', plan_day_id: 'day', exercise_id: 'squat', sort_order: 0, is_main_lift: true, notes: null,
  sets: [set({ id: 'one', target_value: '100' })] };
const log: SetLog = { id: 'log', student_id: 'student', plan_exercise_id: 'exercise', exercise_id: 'squat', set_index: 0,
  weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, adhoc: false,
  plan_day_id: 'day', logged_date: '2026-11-15', logged_at: '2026-11-15T12:00:00Z' };
const sheet = buildAllDaySheet(day('day', { exercises: [exercise], completed_at: log.logged_at }), [log], [], { expandedExerciseId: exercise.id });
const colors = resolveColors('light');
const noop = () => {};
function Screen({ editable = false, trainingSheet = sheet, speed = false }: { speed?: boolean; editable?: boolean; trainingSheet?: typeof sheet }) {
  const editor = useAllDayEditor(noop, () => 'Squat', noop, 'day');
  return <ColorSchemeProvider scheme="light"><AllDayBody speedSetFor={speed && flags.VBT_ENABLED ? row => ({ studentId: 'student', stableSetId: row.stableSetId,
      exerciseId: 'squat', lift: 'squat', ordinal: 1 }) : undefined} sheet={trainingSheet} editable={editable} studentId="student" title="Today"
    exerciseName={() => 'Squat'} allowsRIR={() => false} editor={editor} onSave={noop} onResult={noop} onToggle={noop} onExpand={noop}
    onAddSet={noop} onRemoveSet={noop} onAddExercise={noop} onRemoveExercise={noop} ensureSetLog={async () => 'log'} /></ColorSchemeProvider>;
}
function remote(id = 'delivered', created_at = '2026-11-15T12:00:00Z'): StudentVideo {
  return { id, created_at, set_log_id: 'log', plan_exercise_id: 'exercise', exercise_name: 'Squat', set_index: 0,
    weight_kg: '100', reps: 5, content_type: 'video/mp4', size_bytes: 100, filename: null, logged_at: log.logged_at };
}
let renderer: ReactTestRenderer;
const cameras = () => renderer.root.findAllByType(SetVideoCamera);
const buttons = () => renderer.root.findAllByType(FeedbackPressable);
const press = async (label: string) => {
  const button = buttons().find(node => node.props.accessibilityLabel === label);
  expect(button).toBeDefined();
  await act(async () => { button!.props.onPress(); });
};
const mount = async (editable = false) => { await act(async () => { renderer = create(<Screen editable={editable} />); }); };
const flags = jest.requireMock<{ VBT_ENABLED: boolean }>('../constants');
beforeEach(() => {
  flags.VBT_ENABLED = false;
  mockResults.clear();
  mockFileSize = 12;
  mockUnavailable = undefined;
  setLocaleOverride('en');
  jest.spyOn(videosRepository, 'list').mockResolvedValue({ videos: [remote()] });
  jest.spyOn(uploadsRepository, 'url').mockResolvedValue({ url: 'https://video.test/delivered.mp4', expires_in: 900 });
  jest.spyOn(feedbackRepository, 'list').mockResolvedValue({ items: [] });
});
afterEach(async () => {
  act(() => renderer?.unmount());
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  await AsyncStorage.clear();
  setLocaleOverride(null);
  jest.restoreAllMocks();
  mockPush.mockClear();
});

test('completed AllDayBody keeps a green video entry and opens the existing read-only replay', async () => {
  await mount();
  expect(cameras()).toHaveLength(1);
  expect(cameras()[0].findAllByType(Path)[0].props.stroke).toBe(colors.success);
  expect(cameras()[0].findByType(Path).props.fill).toBe(colors.success);
  await press(t('chat.playVideo'));
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/delivered.mp4');
  act(() => renderer.root.findByType(Video).props.onLoad?.({ duration: 10 } as never));
  expect(renderer.root.findByType(Video).props.paused).toBe(false);
  for (const key of ['student.videoAttachmentV3Controls.copy001', 'student.videoAttachmentV3Controls.copy004', 'student.videoAttachmentV3Controls.copy005'] as const) {
    expect(buttons().map(node => node.props.accessibilityLabel)).not.toContain(t(key));
  }
});

test.each(['delivered', 'uploading', 'failed'] as const)('completed blocks reserve 56dp on every row only in the block with a %s video', async status => {
  const threeSetExercise = { ...exercise, sets: ['one', 'two', 'three'].map((id, index) => set({ id, set_number: index + 1, target_value: '100' })) };
  const emptyExercise = { ...exercise, id: 'empty-exercise', sort_order: 1,
    sets: ['empty-one', 'empty-two', 'empty-three'].map((id, index) => set({ id, set_number: index + 1, target_value: '100' })) };
  const trainingSheet = buildAllDaySheet(day('day', { exercises: [threeSetExercise, emptyExercise], completed_at: log.logged_at }), [log], []);
  trainingSheet.exercises.forEach(block => { block.collapsed = false; });
  if (status !== 'delivered') {
    jest.mocked(videosRepository.list).mockResolvedValue({ videos: [] });
    useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status, setLogId: 'log' } } });
  }
  await act(async () => { renderer = create(<Screen trainingSheet={trainingSheet} />); });
  const row = (id: string) => renderer.root.findAllByType(View).find(node => node.props.testID === `all-day-row-${id}`)!;
  const placeholders = (id: string) => row(id).findAllByType(View).filter(node => node.props.testID === 'completed-video-placeholder');
  expect(cameras()).toHaveLength(1);
  const videoButton = row('one').findAllByType(FeedbackPressable).find(node =>
    node.props.accessibilityLabel === t(status === 'delivered' ? 'chat.playVideo' : status === 'failed' ? 'student.videoDelivery.notUploaded' : 'student.videoUpload.sending'))!;
  expect(StyleSheet.flatten(videoButton.props.style)).toMatchObject({ width: 56, height: 52 });
  expect(placeholders('one')).toHaveLength(0);
  for (const id of ['two', 'three']) {
    expect(placeholders(id)).toHaveLength(1);
    expect(StyleSheet.flatten(placeholders(id)[0].props.style)).toEqual({ width: 56 });
  }
  for (const id of ['empty-one', 'empty-two', 'empty-three']) {
    expect(placeholders(id)).toHaveLength(0);
    expect(row(id).findAllByType(SetVideoCamera)).toHaveLength(0);
  }
});

test('completion preserves gray upload status and upload events turn it green without reopening the day', async () => {
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: [] });
  const dispatch = useVideoUploadStore.getState().dispatch;
  dispatch('student', 'one', { type: 'failed', message: 'Previous attempt failed' });
  dispatch('student', 'one', { type: 'uploadStarted', attachmentId: 'delivered' });
  dispatch('student', 'one', { type: 'setLogReady', setLogId: 'log' });
  await mount(true);
  expect(cameras()[0].findAllByType(Path)[0].props.stroke).toBe(colors.textMuted);
  await act(async () => { renderer.update(<Screen />); });
  expect(cameras()).toHaveLength(1);
  expect(cameras()[0].findAllByType(Path)[0].props.stroke).toBe(colors.textMuted);
  await act(async () => { dispatch('student', 'one', { type: 'progress', progress: 0.5 }); });
  expect(cameras()[0].findByType(Path).props.fill).toBe(colors.textMuted);
  expect(buttons().filter(node => node.props.accessibilityLabel === t('chat.playVideo'))).toHaveLength(0);
  await act(async () => { dispatch('student', 'one', { type: 'succeeded', attachmentId: 'delivered' }); });
  expect(cameras()[0].findAllByType(Path)[0].props.stroke).toBe(colors.success);
  await press(t('chat.playVideo'));
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/delivered.mp4');
});


test.each(['failed', 'waiting'] as const)('completed sets render %s status without capture or replay', async status => {
  useVideoUploadStore.setState({ records: { 'student:one': {
    ...EMPTY_VIDEO_UPLOAD, status, setLogId: 'log', localUri: 'file:///pending.mp4', attachmentId: 'old',
  } } });
  await mount();
  expect(cameras()).toHaveLength(1);
  expect(cameras()[0].props.state).toBe(status === 'failed' ? 'failed' : 'sending');
  if (status === 'waiting') expect(cameras()[0].findByType(Path).props.fill).toBe(colors.textMuted);
  expect(buttons().filter(node => node.props.accessibilityLabel === t('chat.playVideo'))).toHaveLength(0);
  expect(buttons().filter(node => node.props.accessibilityLabel === t('student.videoAttachmentV3Controls.copy001'))).toHaveLength(0);
});

test.each([false, true])('an uploaded file without a set binding never turns green (older remote exists: %s)', async olderRemote => {
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: olderRemote ? [remote('old', '2026-11-14T12:00:00Z')] : [] });
  useVideoUploadStore.setState({ records: { 'student:one': {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', attachmentId: 'unbound', localUri: 'file:///unbound.mp4',
    createdAt: Date.parse('2026-11-15T12:00:00Z'),
  } } });
  await mount();
  expect(cameras()).toHaveLength(1);
  expect(cameras()[0].findAllByType(Path)[0].props.stroke).toBe(colors.textMuted);
  expect(buttons().filter(node => node.props.accessibilityLabel === t('chat.playVideo'))).toHaveLength(0);
});

test('a completed set without video has neither video icon nor capture entry; editable sets keep capture', async () => {
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: [] });
  await mount();
  expect(cameras()).toHaveLength(0);
  expect(buttons().filter(node => node.props.accessibilityLabel === t('student.videoAttachmentV3Controls.copy001'))).toHaveLength(0);
  await act(async () => { renderer.update(<Screen editable />); });
  expect(cameras()).toHaveLength(1);
  expect(cameras()[0].findAllByType(Path)[0].props.stroke).toBe(colors.setCameraIcon);
  expect(buttons().filter(node => node.props.accessibilityLabel === t('student.videoAttachmentV3Controls.copy001'))).toHaveLength(1);
});

test('newest remote clip wins over an older retained local clip and renews its signed playback URL', async () => {
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: [remote('old', '2026-11-14T12:00:00Z'), remote('new')] });
  useVideoUploadStore.setState({ records: { 'student:one': {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', attachmentId: 'old', setLogId: 'log', localUri: 'file:///old.mp4',
    createdAt: Date.parse('2026-11-14T12:00:00Z'),
  } } });
  jest.mocked(uploadsRepository.url).mockResolvedValueOnce({ url: 'https://video.test/new.mp4', expires_in: 900 })
    .mockResolvedValueOnce({ url: 'https://video.test/renewed.mp4', expires_in: 900 });
  await mount();
  await press(t('chat.playVideo'));
  expect(uploadsRepository.url).toHaveBeenCalledWith('new');
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/new.mp4');
  await act(async () => { renderer.root.findByType(Video).props.onError({ error: { errorString: 'expired' } }); });
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/renewed.mp4');
  expect(uploadsRepository.url).toHaveBeenLastCalledWith('new');
});

test('read-only replay retains the coach-reviewed badge and opens the matching feedback', async () => {
  jest.mocked(feedbackRepository.list).mockResolvedValue({ items: [{ id: 'feedback', coach_id: 'coach', student_id: 'student',
    day_date: '2026-11-15', plan_exercise_id: 'exercise', video_id: 'delivered', text: 'Reviewed',
    posted_at: '2026-11-15T13:00:00Z', read_at: null }] });
  await mount();
  await press(t('chat.playVideo'));
  await press(t('training.coachReviewed'));
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/(student)/feedback/[feedbackId]', params: { feedbackId: 'feedback' } });
  expect(renderer.root.findAllByType(Video)).toHaveLength(0);
});

test('editable delivered video opens paused with replace and delete, without capture', async () => {
  useVideoUploadStore.setState({ records: { 'student:one': {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', attachmentId: 'delivered', setLogId: 'log', localUri: 'file:///local.mp4',
  } } });
  await mount(true);
  await press(t('student.videoAttachmentV3Controls.copy006'));
  expect(buttons().map(node => node.props.accessibilityLabel)).not.toContain(t('student.videoAttachmentV3Controls.copy001'));
  expect(renderer.root.findByType(Video).props.resizeMode).toBe('contain');
  act(() => renderer.root.findByType(Video).props.onLoad?.({ duration: 10 } as never));
  expect(renderer.root.findByType(Video).props.paused).toBe(true);
  for (const key of ['student.videoAttachmentV3Controls.copy004', 'student.videoAttachmentV3Controls.copy005'] as const) {
    const button = buttons().find(node => node.props.accessibilityLabel === t(key));
    expect(button).toBeDefined();
    expect(button!.props.disabled).toBe(false);
  }
});

test('136 server-only training replay opens paused, allows replacement and deletes on the server', async () => {
  const remove = jest.spyOn(uploadsRepository, 'remove').mockResolvedValue(undefined);
  await hydrateRemoteVideoAttachments('student', [{ stableSetId: 'one', setLogId: 'log' }]);
  await mount(true);
  await press(t('student.videoAttachmentV3Controls.copy006'));
  const player = renderer.root.findByType(Video);
  act(() => player.props.onLoad?.({ duration: 10 } as never));
  expect(player.props.paused).toBe(true);
  expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain('Video');
  for (const label of ['Replace', 'Delete']) {
    expect(buttons().find(node => node.props.accessibilityLabel === label)?.props.disabled).toBe(false);
  }
  jest.mocked(videosRepository.list).mockResolvedValueOnce({ videos: [] });
  await act(async () => hydrateRemoteVideoAttachments('student', [{ stableSetId: 'one', setLogId: 'log' }]));
  expect(renderer.root.findByType(Video)).toBe(player);
  expect(useVideoUploadStore.getState().records['student:one']).toMatchObject({
    status: 'uploaded', attachmentId: 'delivered', setLogId: 'log', localUri: null,
  });
  await press('Delete');
  expect(remove).not.toHaveBeenCalled();
  await act(async () => renderer.root.findByProps({ testID: 'replay-confirm-delete' }).props.onPress());
  expect(remove).toHaveBeenCalledWith('delivered');
  expect(useVideoUploadStore.getState().records['student:one']).toBeUndefined();
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
  expect(cameras()[0].props.state).toBe('empty');
});

test('delivery and cleanup keep the running decoder, while renewal uses the new attachment', async () => {
  const dispatch = useVideoUploadStore.getState().dispatch;
  dispatch('student', 'one', { type: 'prepared', localUri: 'file:///local.mp4', sizeBytes: 12 });
  dispatch('student', 'one', { type: 'setLogReady', setLogId: 'log' });
  dispatch('student', 'one', { type: 'uploadStarted', attachmentId: 'pending' });
  await mount(true);
  await press(t('student.videoUpload.sending'));
  const player = renderer.root.findByType(Video);
  act(() => player.props.onLoad?.({ duration: 10 } as never));
  await press(t('chat.playVideo'));
  act(() => player.props.onProgress?.({ currentTime: 4 } as never));
  await act(async () => {
    dispatch('student', 'one', { type: 'succeeded', attachmentId: 'final' });
    dispatch('student', 'one', { type: 'localCleared' });
  });
  expect(renderer.root.findByType(Video)).toBe(player);
  expect(player.props.source).toEqual({ uri: 'file:///local.mp4' });
  expect(player.props.paused).toBe(false);
  const track = renderer.root.findAllByType(View).find(node => node.props.accessibilityRole === 'adjustable')!;
  expect(track.props.accessibilityValue.now).toBe(4);
  expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain('Delivered to coach');
  await act(async () => player.props.onError?.({} as never));
  expect(uploadsRepository.url).toHaveBeenCalledWith('final');
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/delivered.mp4');
});

test('delete asks first, Back and Cancel keep the clip, failure stays, success restores capture', async () => {
  useVideoUploadStore.setState({ records: { 'student:one': {
    ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', attachmentId: 'delivered', setLogId: 'log', localUri: 'file:///local.mp4',
  } } });
  const remove = jest.spyOn(videoUploadManager, 'remove').mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(async id => {
    useVideoUploadStore.getState().dispatch(id.studentId, id.stableSetId, { type: 'remove' });
  });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await mount(true);
  await press('Delivered to coach');
  const confirm = () => renderer.root.findByProps({ testID: 'replay-confirm-delete' });
  await press('Delete');
  expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain('Your coach will lose access too.');
  await act(async () => renderer.root.findAllByType(Modal).at(-1)!.props.onRequestClose());
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  await press('Delete');
  await press('Cancel');
  expect(remove).not.toHaveBeenCalled();
  await press('Delete');
  await act(async () => confirm().props.onPress());
  expect(alert).toHaveBeenCalledWith('', t('student.videoAttachmentViewModel.copy001'), expect.anything());
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  await press('Delete');
  await act(async () => { const accept = confirm().props.onPress; accept(); accept(); });
  expect(remove).toHaveBeenCalledTimes(2);
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
  expect(cameras()[0].props.state).toBe('empty');
});

test('failed camera opens replay first, then uses existing missing-original recovery', async () => {
  useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'failed' } } });
  jest.spyOn(videoUploadManager, 'needsReselection').mockReturnValue(true);
  await mount(true);
  await press('Not uploaded');
  const texts = () => renderer.root.findAllByType(Text).map(node => node.props.children);
  expect(texts()).toContain(t('student.videoAttachmentSection.copy004'));
  expect(texts()).not.toContain('Still on this phone');
  expect(texts()).not.toContain(t('student.videoDelivery.missingTitle'));
  await press('Delete');
  expect(texts()).toContain("Your coach hasn't received this video.");
  await press('Cancel');
  await act(async () => renderer.root.findByProps({ testID: 'replay-retry' }).props.onPress());
  expect(texts()).toContain(t('student.videoDelivery.missingTitle'));
  await act(async () => renderer.root.findAllByType(Modal).at(-1)!.props.onRequestClose());
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
});

test('cached uploaded record survives restart for completed playback and the inline editor', async () => {
  await hydrateRemoteVideoAttachments('student', [{ stableSetId: 'one', setLogId: 'log' }]);
  resetVideoUploadStoreForTests();
  jest.mocked(videosRepository.list).mockRejectedValue(new Error('offline'));
  await mount();
  await press(t('chat.playVideo'));
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/delivered.mp4');
  await act(async () => renderer.update(<VideoAttachmentControls studentId="student" stableSetId="one" editable
    ensureSetLog={async () => 'log'} buildLogRequest={() => { throw new Error('unused'); }} />));
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/delivered.mp4');
  expect(buttons().map(node => node.props.accessibilityLabel)).toEqual(expect.arrayContaining(['Replace', 'Delete']));
  expect(useVideoUploadStore.getState().records['student:one']).toMatchObject({ status: 'uploaded', attachmentId: 'delivered' });
});

test('the athlete can play while a manual retry is sending', async () => {
  useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'failed', localUri: 'file:///local.mp4', prepared: true, sizeBytes: 12 } } });
  jest.spyOn(videoUploadManager, 'needsReselection').mockReturnValue(false);
  let finish!: () => void;
  const retry = jest.spyOn(videoUploadManager, 'retry').mockImplementationOnce(async () => {
    useVideoUploadStore.getState().dispatch('student', 'one', { type: 'uploadStarted', attachmentId: 'new' });
    await new Promise<void>(resolve => { finish = resolve; });
  });
  await mount(true);
  await press('Not uploaded');
  expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain('Still on this phone');
  const player = renderer.root.findByType(Video);
  act(() => player.props.onLoad?.({ duration: 10 } as never));
  await press('Retry');
  try {
    expect(retry).toHaveBeenCalledTimes(1);
    await press(t('chat.playVideo'));
    expect(player.props.paused).toBe(false);
  } finally { await act(async () => finish()); }
});

test('losing write access dismisses delete and Back closes the replay', async () => {
  useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded',
    attachmentId: 'delivered', setLogId: 'log', localUri: 'file:///local.mp4' } } });
  const controls = (editable: boolean) => <VideoAttachmentControls compact studentId="student" stableSetId="one" editable={editable}
    ensureSetLog={async () => 'log'} buildLogRequest={() => { throw new Error('unused'); }} />;
  await act(async () => { renderer = create(controls(true)); });
  await press('Delivered to coach');
  await press('Delete');
  await act(async () => renderer.update(controls(false)));
  for (const label of ['Replace', 'Delete']) expect(buttons().map(node => node.props.accessibilityLabel)).not.toContain(label);
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
});

test('136 at 360dp and 1.3x English the status has its own row and all actions retain labels', async () => {
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 360, height: 740, fontScale: 1.3, scale: 3 });
  useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'failed', localUri: 'file:///local.mp4', prepared: true, sizeBytes: 12 } } });
  await mount(true);
  await press('Not uploaded');
  const modal = renderer.root.findByType(Modal);
  const status = modal.findAllByType(View).find(n => n.props.accessibilityLiveRegion === 'polite')!;
  expect(status.props.accessibilityLabel).toBe('Not uploaded. Still on this phone');
  expect(StyleSheet.flatten(status.parent!.props.style).flexDirection).toBe('column');
  const labels = modal.findAllByType(FeedbackPressable).map(button => button.props.accessibilityLabel);
  expect(labels).toEqual(expect.arrayContaining(['Retry', 'Replace', 'Delete', t('chat.closePlayback'),
    t('student.cameraRecorderComponents.copy006')]));
});

test('136 a pre-upgrade uploaded record keeps its write controls', async () => {
  await AsyncStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 2, records: {
    'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', progress: 1, attachmentId: 'delivered',
      setLogId: 'log', sizeBytes: 100, createdAt: 1735000000000 },
  } }));
  await useVideoUploadStore.getState().hydrate();
  await mount(true);
  await press('Delivered to coach');
  const player = renderer.root.findByType(Video);
  expect(player.props.source.uri).toBe('https://video.test/delivered.mp4');
  act(() => player.props.onLoad?.({ duration: 12 } as never));
  expect(player.props.paused).toBe(true);
  expect(buttons().map(node => node.props.accessibilityLabel)).toEqual(expect.arrayContaining(['Replace', 'Delete']));
});

test('136R2 delete confirmation expires when the local clip changes', async () => {
  const original = { ...EMPTY_VIDEO_UPLOAD, createdAt: 1, status: 'failed' as const, localUri: 'file:///a.mp4' };
  useVideoUploadStore.setState({ records: { 'student:one': original } });
  await mount(true);
  await press('Not uploaded');
  await press('Delete');
  expect(renderer.root.findAllByType(Modal)).toHaveLength(2);
  await act(async () => useVideoUploadStore.setState({ records: { 'student:one': { ...original, createdAt: 2, localUri: 'file:///b.mp4' } } }));
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  expect(renderer.root.findAllByProps({ testID: 'replay-confirm-delete' })).toHaveLength(0);
  expect(renderer.root.findByType(Video).props.source.uri).toBe('file:///b.mp4');
});

test('136R2 replacing a delivered clip changes the picture before another delete', async () => {
  const original = { ...EMPTY_VIDEO_UPLOAD, createdAt: 1, status: 'uploaded' as const, attachmentId: 'a', setLogId: 'log' };
  useVideoUploadStore.setState({ records: { 'student:one': original } });
  jest.mocked(uploadsRepository.url).mockImplementation(async id => ({ url: 'https://video.test/' + id, expires_in: 900 }));
  await mount(true);
  await press('Delivered to coach');
  await press('Delete');
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/a');
  await act(async () => useVideoUploadStore.setState({ records: { 'student:one': { ...original, createdAt: 2, attachmentId: 'b' } } }));
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  expect(renderer.root.findByType(Video).props.source.uri).toBe('https://video.test/b');
});

test.each([0, 7, 12])('136R2 failed clip hint checks a prepared file of %i bytes', async size => {
  mockFileSize = size;
  useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'failed',
    localUri: 'file:///local.mp4', prepared: true, sizeBytes: 12 } } });
  await mount(true);
  await press('Not uploaded');
  expect(renderer.root.findAllByType(Text).some(node => node.props.children === 'Still on this phone')).toBe(size === 12);
});

test('136R2 retry stays locked on reopen and a rejected request alerts the current replay', async () => {
  useVideoUploadStore.setState({ records: { 'student:one': {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', localUri: 'file:///local.mp4', prepared: true, sizeBytes: 12,
  } } });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let fail!: () => void;
  const retry = jest.spyOn(videoUploadManager, 'retry').mockImplementationOnce(() => new Promise<void>((_, reject) => {
    fail = () => reject(new Error('offline'));
  }));
  const screen = (key: number) => <VideoAttachmentControls key={key} compact editable studentId="student" stableSetId="one"
    closeReplay={() => {}} ensureSetLog={async () => 'log'} buildLogRequest={() => { throw new Error('unused'); }} />;
  await act(async () => { renderer = create(screen(1)); });
  await press('Retry');
  await act(async () => renderer.update(screen(2)));
  try {
    for (const action of ['retry', 'replace', 'delete']) {
      expect(renderer.root.findByProps({ testID: 'replay-' + action }).props.disabled).toBe(true);
    }
  } finally { await act(async () => { fail(); }); }
  expect(retry).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledWith('', t('student.videoAttachmentViewModel.copy001'), expect.anything());
  expect(renderer.root.findByProps({ testID: 'replay-retry' }).props.disabled).toBe(false);
});

const newerVideos = () => Array.from({ length: 100 }, (_, i) => ({ ...remote(), id: `newer-${i}`, set_log_id: `newer-${i}` }));
test.each([false, true])('145 an empty list cannot revive a deleted measured video with VBT %s', async enabled => {
  flags.VBT_ENABLED = enabled;
  saveOlderResult('deleted');
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: [] });
  const cached = buildAllDaySheet(day('day', { exercises: [exercise], completed_at: log.logged_at }),
    [{ ...log, ready_video_id: 'deleted' }], [], { expandedExerciseId: exercise.id });
  await act(async () => { renderer = create(<Screen trainingSheet={cached} speed />); });
  expect(renderer.root.findAllByType(SetVideoCamera)).toHaveLength(0);
  expect(uploadsRepository.url).not.toHaveBeenCalled();
});

test.each(['older', undefined])('completed set reopens measured video outside the latest 100 without upload state (log link %s)', async ready_video_id => {
  flags.VBT_ENABLED = true;
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: newerVideos() });
  saveOlderResult();
  const old = buildAllDaySheet(day('day', { exercises: [exercise], completed_at: log.logged_at }),
    [{ ...log, ready_video_id }], [], { expandedExerciseId: exercise.id });
  await act(async () => { renderer = create(<Screen trainingSheet={old} speed />); });
  await press(t('chat.playVideo'));
  expect(uploadsRepository.url).toHaveBeenCalledWith('older');
  act(() => renderer.root.findByType(Video).props.onLoad?.({ duration: 5 } as never));
  const labels = renderer.root.findByType(Modal).findAllByType(Text).map(node => node.props.children);
  expect(labels).not.toContain('× 5');
  expect(labels).toContain('100 kg · RPE 8');
  await press(t('vbt.detail'));
  expect(JSON.stringify(renderer.toJSON())).toContain(t('vbt.title'));
});

test.each([false, true])('145 stale log at the wall limit cannot play a deleted clip with VBT %s', async enabled => {
  flags.VBT_ENABLED = enabled;
  saveOlderResult();
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: newerVideos() });
  jest.mocked(uploadsRepository.url).mockRejectedValue(new Error('deleted'));
  const cached = buildAllDaySheet(day('day', { exercises: [exercise], completed_at: log.logged_at }),
    [{ ...log, ready_video_id: 'older' }], [], { expandedExerciseId: exercise.id });
  await act(async () => { renderer = create(<Screen trainingSheet={cached} speed />); });
  expect(cameras()).toHaveLength(0);
  if (enabled) expect(uploadsRepository.url).toHaveBeenCalledWith('older');
  else expect(uploadsRepository.url).not.toHaveBeenCalled();
});

test.each([false, true])('145 only enabled formal replay uses today’s retained original and offers measurement (%s)', async enabled => {
  flags.VBT_ENABLED = enabled;
  const uri = 'file:///documents/video.mp4';
  useVideoUploadStore.setState({ records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: 'log',
    attachmentId: 'delivered', createdAt: Date.now(), speedOriginal: { uri, startSeconds: 2, endSeconds: 6 } } } });
  await act(async () => { renderer = create(<Screen speed />); });
  await press(t('chat.playVideo'));
  const player = renderer.root.findByType(Video);
  act(() => player.props.onLoad?.({ duration: 4 } as never));
  if (enabled) expect(player.props.source).toEqual({ uri, cropStart: 2000, cropEnd: 6000 });
  else expect(uploadsRepository.url).toHaveBeenCalledWith('delivered');
  expect(buttons().some(node => node.props.accessibilityLabel === t('vbt.start'))).toBe(enabled);
});

test.each([true, false])('145 offline calendar plays only the delivered selection without speed controls (historyChip %s)', async historyChip => {
  flags.VBT_ENABLED = true;
  const uri = 'file:///documents/original.mp4';
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded',
    setLogId: 'log', attachmentId: 'delivered', createdAt: Date.now(), speedOriginal: { uri, startSeconds: 2, endSeconds: 6 } } } });
  await act(async () => {
    renderer = create(<CompletedVideoReplayProvider studentId="student">
      <CompletedSetVideo compact historyChip={historyChip} setLogId="log" stableSetId="one" readyVideoId="delivered"
        badge={{ exerciseName: 'Squat', weightKg: 100, reps: 5 }} />
    </CompletedVideoReplayProvider>);
  });
  jest.mocked(uploadsRepository.url).mockRejectedValue(new Error('offline'));
  await press(t('chat.playVideo'));
  expect(uploadsRepository.url).not.toHaveBeenCalled();
  const player = renderer.root.findByType(Video);
  expect(player.props.source).toEqual({ uri, cropStart: 2000, cropEnd: 6000 });
  act(() => player.props.onLoad?.({ duration: 4 } as never));
  expect(buttons().map(node => node.props.accessibilityLabel)).not.toContain(t('vbt.start'));
});

test('145 calendar retries remote playback on the recovered original with the same selection for export', async () => {
  flags.VBT_ENABLED = true;
  const clip = { uri: 'file:///documents/original.mp4', startSeconds: 2, endSeconds: 6 };
  mockUnavailable = clip.uri;
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded',
    setLogId: 'log', attachmentId: 'delivered', createdAt: Date.now(), speedOriginal: clip } } });
  await act(async () => {
    renderer = create(<CompletedVideoReplayProvider studentId="student">
      <CompletedSetVideo compact historyChip setLogId="log" stableSetId="one" readyVideoId="delivered"
        badge={{ exerciseName: 'Squat', weightKg: 100, reps: 5 }} />
    </CompletedVideoReplayProvider>);
  });
  await press(t('chat.playVideo'));
  const player = () => renderer.root.findByType(Video);
  expect(player().props.source).toEqual({ uri: 'https://video.test/delivered.mp4' });
  mockUnavailable = undefined;
  await act(async () => player().props.onError?.({} as never));
  expect(player().props.source).toEqual({ uri: clip.uri, cropStart: 2000, cropEnd: 6000 });
  const gallery = jest.requireActual<typeof import('../video-upload/gallery-save')>('../video-upload/gallery-save');
  const save = jest.spyOn(gallery, 'saveSelectedVideo').mockResolvedValue(undefined);
  await press(t('student.cameraRecorderComponents.copy006'));
  expect(save).toHaveBeenCalledWith(clip, expect.anything(), expect.anything());
});

test('145 calendar cannot substitute an old original when the log identifies a different attachment', async () => {
  flags.VBT_ENABLED = true;
  jest.mocked(videosRepository.list).mockRejectedValue(new Error('offline'));
  useVideoUploadStore.setState({ hydrated: true, records: { 'student:one': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded',
    setLogId: 'log', attachmentId: 'old', createdAt: Date.now(),
    speedOriginal: { uri: 'file:///documents/old.mp4', startSeconds: 2, endSeconds: 6 } } } });
  await act(async () => {
    renderer = create(<CompletedVideoReplayProvider studentId="student">
      <CompletedSetVideo compact historyChip setLogId="log" stableSetId="one" readyVideoId="new"
        badge={{ exerciseName: 'Squat', weightKg: 100, reps: 5 }} />
    </CompletedVideoReplayProvider>);
  });
  await press(t('chat.playVideo'));
  expect(uploadsRepository.url).toHaveBeenCalledWith('new');
});

function saveOlderResult(attachmentId = 'older') {
  saveSpeed({ studentId: 'student', stableSetId: 'one', attachmentId }, {
    result: { engineVersion: '1', metricVersion: '1', frames: [], reps: [], reason: null },
    circle: { time: 1, x: .2, y: .5, radius: .1 }, startSeconds: 0, endSeconds: 5, diameterM: .45,
    lift: 'squat', exerciseId: 'squat', ordinal: 1, weightKg: 100, reps: 5, measuredAt: 1,
  });
}

test.each([false, true])('145 editable set outside the latest 100 only recovers its measured attachment with VBT %s', async enabled => {
  flags.VBT_ENABLED = enabled;
  jest.mocked(videosRepository.list).mockResolvedValue({ videos: newerVideos() });
  saveOlderResult();
  const sets = [{ stableSetId: 'one', setLogId: 'log', readyVideoId: 'older' }];
  await hydrateRemoteVideoAttachments('student', sets);
  await hydrateRemoteVideoAttachments('student', sets);
  expect(useVideoUploadStore.getState().records['student:one']?.attachmentId).toBe(enabled ? 'older' : undefined);
  if (!enabled) expect(uploadsRepository.url).not.toHaveBeenCalled();
});
