import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as buildTrack from '@/config/build-track';
import { abortPrivacyRequests, resumePrivacyRequests } from '@/api/privacy-requests';
import { galleryPermission, saveRecordingVideo, saveReplayVideo } from '../gallery-save';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as RN from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { presentBadge } from '@/features/video-player/badge-presentation';
import { BadgeCaptureHost } from '@/features/video-player/BadgeCaptureHost';
import { VideoBadgeCard } from '@/features/video-player/VideoBadgeCard';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { VideoAttachmentControls } from '../VideoAttachmentControls';
import { EMPTY_VIDEO_UPLOAD } from '../model';
import { useVideoUploadStore } from '../store';
import { aliasRecordingSource, beginUploadPreparation, startRecordingSave, uploadPreparationFinished } from '../recording-gallery';
import { uploadsRepository } from '@/api/domains/uploads';
import { setsRepository } from '@/api/domains/sets';

const source = 'file:///documents/training-videos/synthetic.mp4';
const currentSet = { exerciseName: 'Squat', setOrdinal: 1, weightKg: 145, reps: 5, rpe: null };
const mockInfo = jest.fn(async (_uri: string) => ({ durationMs: 5000, displayWidth: 720, displayHeight: 1280 }));
const mockBitmap = { release: jest.fn() };
const mockCapture = jest.fn(async (_tag: number) => mockBitmap);
const mockBurn = jest.fn(async () => ({ uri: 'file:///cache/badged.mp4' }));
const mockPermission = jest.fn(async () => ({ granted: true, canAskAgain: false }));
const mockSave = jest.fn(async (_uri: string): Promise<{ id?: string; uri?: string } | undefined> => undefined);
const mockDownload = jest.fn<(...args: unknown[]) => Promise<void>>();
jest.mock('expo-media-library', () => ({ getPermissionsAsync: () => mockPermission(), Asset: { create: (uri: string) => mockSave(uri) } }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache' }, document: { uri: 'file:///documents' } },
  File: class {
    uri: string; constructor(path: string | { uri: string }, name?: string) { this.uri = typeof path === 'string' ? path : path.uri + '/' + name; }
    exists = true;
    size = 300000;
    async copy() {}
    delete() {}
    static downloadFileAsync(...args: unknown[]) { return mockDownload(...args); }
  },
}));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => ({ __esModule: true, default: 'Video' }));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

let tree: ReactTestRenderer;
const initialAppState = RN.AppState.currentState;
beforeEach(() => { RN.AppState.currentState = 'active'; });
afterEach(() => {
  act(() => tree?.unmount());
  RN.AppState.currentState = initialAppState;
  useVideoUploadStore.setState({ records: {} });
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
});

async function openAttachmentAndExport(cleaned: boolean | 'delivered' = false) {
  jest.useFakeTimers();
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ hasCamera: async () => true, trimInfo: mockInfo, captureBadge: mockCapture, burnBadge: mockBurn });
  const toast = jest.spyOn(RN.ToastAndroid, 'show').mockImplementation(() => {});
  jest.spyOn(jest.requireActual<typeof import('react-native')>('react-native'), 'findNodeHandle').mockReturnValue(17);
  const query = jest.spyOn(setsRepository, 'range').mockRejectedValue(new Error('unexpected set read'));
  // The completed camera save and its retained/prepared aliases precede this manual export.
  const previous = startRecordingSave('file:///cache/camera.mp4', JSON.stringify(presentBadge(currentSet, 'export')), async ready => { await ready; return true; });
  beginUploadPreparation('file:///cache/camera.mp4');
  aliasRecordingSource('file:///cache/camera.mp4', source);
  aliasRecordingSource(source, 'attachment');
  uploadPreparationFinished(source);
  await previous;
  useVideoUploadStore.setState({ records: { 'student:set': { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded',
    localUri: source, attachmentId: 'attachment', setLogId: 'log', savedToPhotos: true } } });
  await act(async () => { tree = create(<SafeAreaInsetsContext.Provider value={{ top: 24, bottom: 24, left: 0, right: 0 }}>
    <BadgeCaptureHost><VideoAttachmentControls compact editable stableSetId="set" studentId="student"
      ensureSetLog={async () => 'log'} buildLogRequest={() => { throw new Error('unexpected log write'); }}
      speedSet={cleaned === 'delivered' ? { studentId: 'student', stableSetId: 'set', exerciseId: 'squat', lift: 'squat', ordinal: 1 } : undefined}
      badge={currentSet} /></BadgeCaptureHost>
  </SafeAreaInsetsContext.Provider>); });
  const press = (label: string) => act(async () => {
    tree.root.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === label)!.props.onPress();
  });
  await press(t('student.videoAttachmentV3Controls.copy006'));
  if (cleaned === 'delivered') {
    await act(async () => {
      const store = useVideoUploadStore.getState();
      store.dispatch('student', 'set', { type: 'speedOriginal', clip: { uri: 'file:///uncut.mp4', startSeconds: 1, endSeconds: 4 } });
      store.dispatch('student', 'set', { type: 'succeeded', attachmentId: 'attachment' });
      store.dispatch('student', 'set', { type: 'localCleared', keepOriginal: true });
    });
  } else if (cleaned) {
    jest.spyOn(uploadsRepository, 'url').mockResolvedValue({ url: 'https://example.test/renewed', expires_in: 900 });
    await act(async () => { useVideoUploadStore.getState().dispatch('student', 'set', { type: 'localCleared' }); });
  }
  const controls = tree.root.findByType(RN.Modal).findAllByType(FeedbackPressable).map(node => node.props.accessibilityLabel);
  expect(controls).toEqual(expect.arrayContaining([t('chat.closePlayback'),
    t('student.videoAttachmentV3Controls.copy004'), t('student.videoAttachmentV3Controls.copy005')]));
  expect(controls).not.toContain(t('student.videoAttachmentV3Controls.copy001'));
  expect(controls).not.toContain(t('training.previewExpand'));
  expect(controls).not.toContain(t('training.previewCollapse'));
  await press(t('student.cameraRecorderComponents.copy006'));
  return { toast, query };
}

test.each(['foreground dialog', 'whole tree'])('local replay saves after recording when native layout reaches the %s', async layout => {
  const { toast, query } = await openAttachmentAndExport();
  expect(query).not.toHaveBeenCalled();
  expect(mockPermission).toHaveBeenCalledTimes(1);
  expect(mockInfo).toHaveBeenCalledWith(source);
  expect(mockDownload).not.toHaveBeenCalled();
  // Deliver native layout only to the foreground Dialog; the Activity behind it can be occluded.
  const modal = tree.root.findByType(RN.Modal);
  const exportCard = (layout === 'foreground dialog' ? modal : tree.root).findAllByType(VideoBadgeCard).find(node => node.props.form === 'export');
  const capturedFields = exportCard?.props.info;
  if (exportCard) await act(async () => exportCard.parent!.props.onLayout());
  await act(async () => jest.advanceTimersByTime(5100));
  expect(toast.mock.calls.map(call => call[0])).toEqual([t('chat.videoExport.saved')]);
  expect(capturedFields).toMatchObject({ exerciseName: 'Squat', weightKg: 145, reps: 5, rpe: null });
  expect(mockCapture).toHaveBeenCalledWith(17);
  expect(mockBurn).toHaveBeenCalledTimes(1);
  expect(mockSave.mock.calls).toEqual([['file:///cache/badged.mp4']]);
});

test.each(['PERMISSION', 'INSPECT', 'BACKGROUND', 'CAPTURE'] as const)('a replay failure reports only %s and never publishes the source', async stage => {
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  if (stage === 'PERMISSION') mockPermission.mockResolvedValueOnce({ granted: false, canAskAgain: false });
  if (stage === 'INSPECT') mockInfo.mockRejectedValueOnce(new Error(source));
  if (stage === 'BACKGROUND') RN.AppState.currentState = 'background';
  const { toast } = await openAttachmentAndExport();
  await act(async () => jest.advanceTimersByTime(5100));
  expect(warning.mock.calls.filter(call => call[0] === '[video.replay_save]')).toEqual([['[video.replay_save]', stage]]);
  expect(mockBurn).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(t(stage === 'PERMISSION' ? 'chat.videoExport.photoPermissionDenied' : 'chat.videoExport.failed'), RN.ToastAndroid.LONG);
});

test('delivery never switches an open trimmed replay export to the uncut original', async () => {
  await openAttachmentAndExport('delivered');
  expect(mockInfo).toHaveBeenCalledWith(source);
  expect(mockInfo).not.toHaveBeenCalledWith('file:///uncut.mp4');
  const card = tree.root.findByType(RN.Modal).findAllByType(VideoBadgeCard).find(node => node.props.form === 'export')!;
  await act(async () => card.parent!.props.onLayout());
});

test('after cleanup an accepted save downloads the current attachment without switching the player', async () => {
  const { toast } = await openAttachmentAndExport(true);
  expect(uploadsRepository.url).toHaveBeenCalledWith('attachment');
  expect(mockDownload).toHaveBeenCalledWith('https://example.test/renewed', expect.anything(), expect.anything());
  const card = tree.root.findByType(RN.Modal).findAllByType(VideoBadgeCard).find(node => node.props.form === 'export')!;
  await act(async () => card.parent!.props.onLayout());
  expect(toast).toHaveBeenCalledWith(t('chat.videoExport.saved'), RN.ToastAndroid.SHORT);
});

test.each(['back before capture', 'close during capture'] as const)('%s keeps the accepted replay save alive', async transition => {
  let finishInspect!: () => void;
  if (transition === 'back before capture') {
    mockInfo.mockImplementationOnce(() => new Promise(resolve => {
      finishInspect = () => resolve({ durationMs: 5000, displayWidth: 720, displayHeight: 1280 });
    }));
  }
  const { toast } = await openAttachmentAndExport();
  await act(async () => {
    if (transition === 'back before capture') tree.root.findByType(RN.Modal).props.onRequestClose();
    else tree.root.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === t('chat.closePlayback'))!.props.onPress();
  });
  expect(tree.root.findAllByType(RN.Modal)).toHaveLength(0);
  if (finishInspect) await act(async () => finishInspect());
  const exportCard = tree.root.findAllByType(VideoBadgeCard).find(node => node.props.form === 'export');
  if (exportCard) await act(async () => exportCard.parent!.props.onLayout());
  await act(async () => jest.advanceTimersByTime(5100));
  expect(toast.mock.calls.map(call => call[0])).toEqual([t('chat.videoExport.saved')]);
  expect(mockBurn).toHaveBeenCalledTimes(1);
  expect(mockSave.mock.calls).toEqual([['file:///cache/badged.mp4']]);
});

test('145 export trims a recovered original when the remote download fails', async () => {
  const trim = jest.fn(async () => ({ uri: 'file:///cache/selection.mp4' }));
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ trim, trimInfo: mockInfo, burnBadge: mockBurn });
  mockDownload.mockRejectedValueOnce(new Error('url expired'));
  await saveReplayVideo('https://example.test/expired', currentSet, async () => mockBitmap, async () => true,
    async () => source, 'attachment', { uri: source, startSeconds: 2, endSeconds: 6 });
  expect(trim).toHaveBeenCalledWith(expect.any(String), 2000, 6000);
  expect(mockInfo).toHaveBeenCalledWith('file:///cache/selection.mp4');
  expect(mockInfo).not.toHaveBeenCalledWith(source);
});

test.each(['china', 'global-id', 'global-uri'] as const)('badge export returns the published %s video address', async track => {
  const address = 'content://media/external/video/media/42';
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', track === 'china' ? 'china' : 'global');
  const saveToGallery = jest.fn(async () => address);
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ saveToGallery, trimInfo: mockInfo, burnBadge: mockBurn });
  if (track !== 'china') mockSave.mockResolvedValueOnce(track === 'global-id' ? { id: address } : { uri: address });
  await expect(saveReplayVideo(source, currentSet, async () => mockBitmap, async () => true)).resolves.toBe(address);
  expect(track === 'china' ? saveToGallery : mockSave).toHaveBeenCalledWith('file:///cache/badged.mp4');
});

test('CN on Android 10+ saves through MediaStore without checking gallery permission', async () => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  jest.spyOn(RN.Platform, 'Version', 'get').mockReturnValue(29);
  const saveToGallery = jest.fn(async () => {});
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ saveToGallery });
  await saveRecordingVideo(source, null, async () => mockBitmap, galleryPermission(), 5000);
  expect(mockPermission).not.toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  expect(saveToGallery).toHaveBeenCalledWith(source);
});

test.each(['permission', 'download', 'renewal'])('CN withdrawal while waiting for %s stops remote replay export', async stage => {
  jest.replaceProperty(buildTrack, 'BUILD_TRACK', 'china');
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  mockDownload.mockImplementation(async () => {
    if (stage === 'download') await pending;
    throw new Error('interrupted');
  });
  const refresh = jest.fn(async () => { await pending; return 'https://example.test/renewed'; });
  const save = saveReplayVideo('https://example.test/video', currentSet, async () => mockBitmap, async () => {
    if (stage === 'permission') await pending;
    return true;
  }, refresh).catch(() => {});
  await act(async () => {});
  abortPrivacyRequests();
  release();
  await save;
  try {
    expect(mockDownload).toHaveBeenCalledTimes(stage === 'permission' ? 0 : 1);
    if (stage === 'download') {
      expect(mockDownload).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.objectContaining({
        signal: expect.objectContaining({ aborted: true }),
      }));
      expect(refresh).not.toHaveBeenCalled();
    }
  } finally { resumePrivacyRequests(); }
});
