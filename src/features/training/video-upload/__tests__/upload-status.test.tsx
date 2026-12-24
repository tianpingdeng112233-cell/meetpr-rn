import { ApiError } from '@/api/client';
import { uploadsRepository } from '@/api/domains/uploads';
import { Path } from 'react-native-svg';
import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { Modal, Text } from 'react-native';
import { CameraView } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { OverlayHostProvider } from '../../OverlayHost';
import { setLocaleOverride, t } from '@/i18n';
import { videoUploadManager } from '../manager';
import { EMPTY_VIDEO_UPLOAD, VIDEO_UPLOAD_CONSENT_KEY } from '../model';
import { SetVideoCamera } from '../SetVideoCamera';
import { VideoAttachmentControls } from '../VideoAttachmentControls';
import { flushVideoUploads, resetVideoUploadStoreForTests, useVideoUploadStore } from '../store';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('../training-video-module', () => ({ stripUploadLocation: async () => false }));
jest.mock('@react-native-community/netinfo', () => jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('expo-media-library', () => ({}));
jest.mock('expo-camera', () => ({
  Camera: {
    getCameraPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }),
    getMicrophonePermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }),
    isAvailableAsync: async () => true,
  },
  CameraView: 'NativeCameraView',
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {},
}));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: unknown }>('react-native-safe-area-context/jest/mock').default);

let renderer: ReactTestRenderer;
afterEach(async () => {
  act(() => renderer?.unmount());
  await flushVideoUploads();
  resetVideoUploadStoreForTests();
  await AsyncStorage.clear();
  setLocaleOverride(null);
});

test.each(['en', 'zh', 'zh-Hant'] as const)('the video row shows live integer upload percentages in %s', async locale => {
  setLocaleOverride(locale);
  const dispatch = useVideoUploadStore.getState().dispatch;
  dispatch('student', 'set', { type: 'uploadStarted', attachmentId: 'attachment' });
  await act(async () => {
    renderer = create(<VideoAttachmentControls studentId="student" stableSetId="set" editable={false}
      ensureSetLog={async () => 'set-log'} buildLogRequest={() => { throw new Error('unused'); }} />);
  });
  const text = () => renderer.root.findAllByType(Text).map(node => node.props.children);
  expect(text()).toContain(t('student.videoUpload.sending'));
  act(() => { dispatch('student', 'set', { type: 'progress', progress: 0.424 }); });
  expect(text()).toContain(t('student.videoUpload.sendingProgress', [42]));
  act(() => { dispatch('student', 'set', { type: 'waiting', retry: {
    failureCount: 1, firstFailureAt: 0, lastFailureAt: 0, failure: 'network',
  } }); });
  expect(text()).not.toContain(t('student.videoDelivery.notUploaded'));
  expect(text()).toContain(t('student.videoUpload.sendingProgress', [42]));
  const retryLabel = t('student.videoAttachmentV3Controls.copy009');
  const actionLabels = () => renderer.root.findAllByType(FeedbackPressable).map(node => node.props.accessibilityLabel);
  expect(actionLabels()).not.toContain(retryLabel);
  act(() => { dispatch('student', 'set', {type:'failed',message:'local file missing'}); });
  expect(text()).toContain({en:'Not uploaded', zh:'没传上', 'zh-Hant':'沒傳上'}[locale]);
  expect(actionLabels()).toContain(retryLabel);
});


const mockSession = {
  attachment_id: 'attachment', upload_id: 'upload',
  part_urls: [{ part_number: 1, url: 'https://part/1' }],
};
let mockProgress: (data: { totalBytesSent: number; totalBytesExpectedToSend: number }) => void;
let mockFinish: (response: unknown) => void;
jest.mock('expo-file-system/legacy', () => ({
  FileSystemUploadType: { BINARY_CONTENT: 0 },
  createUploadTask: (_url: string, _uri: string, _options: unknown, callback: typeof mockProgress) => {
    mockProgress = callback;
    return { uploadAsync: () => new Promise(resolve => { mockFinish = resolve; }), cancelAsync: async () => {} };
  },
}));
jest.mock('expo-file-system', () => ({
  File: class {
    uri = 'file:///source'; size = 100; exists = true;
    open() { return { offset: 0, readBytes: () => new Uint8Array(100), close() {} }; }
    write() {} delete() {}
  },
  Directory: class { create() {} }, Paths: { cache: 'file:///cache' },
}));
jest.mock('@/api/domains/uploads', () => ({ uploadsRepository: {
  initiate: async () => mockSession, complete: async () => ({ id: 'attachment' }),
} }));
jest.mock('@/analytics', () => ({ AnalyticsEvent: { MediaUpload: 'media_upload' }, track: async () => {} }));

test.each([false, true])('retry shows transfer progress (saved session: %s)', async resumed => {
  setLocaleOverride('en');
  useVideoUploadStore.setState({ records: { 'student:set': {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', localUri: 'file:///source', sizeBytes: 100,
    prepared: true, setLogId: 'set-log', session: resumed ? mockSession : null,
  } } });
  await act(async () => {
    renderer = create(<VideoAttachmentControls studentId="student" stableSetId="set" editable={false}
      ensureSetLog={async () => 'set-log'} buildLogRequest={() => { throw new Error('unused'); }} />);
  });
  let uploading!: Promise<void>;
  await act(async () => {
    uploading = videoUploadManager.retry({ studentId: 'student', stableSetId: 'set' }, async () => 'set-log');
    for (let tick = 0; tick < 60; tick++) await Promise.resolve();
  });
  try {
    act(() => { mockProgress({ totalBytesSent: 42, totalBytesExpectedToSend: 100 }); });
    expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain('Sending · 42%');
  } finally {
    await act(async () => {
      mockFinish({ status: 200, headers: { ETag: 'etag' } });
      await uploading;
    });
  }
  expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain('Delivered to coach');
});


test('one retry opens reselection when saved parts belong to a failed session and the local file is truncated', async () => {
  useVideoUploadStore.setState({ records: { 'student:set': {
    ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: 'set-log', localUri: 'file:///source',
    sizeBytes: 200, prepared: true, session: mockSession, parts: [{ part_number: 1, etag: 'etag' }],
  } } });
  const complete = jest.spyOn(uploadsRepository, 'complete').mockRejectedValueOnce(new ApiError('backend', 'failed', {
    status: 409, code: 'UPLOAD_INVALID_STATE', envelope: { error: 'UPLOAD_INVALID_STATE', status: 'failed' },
  }));
  try {
    await act(async () => {
      renderer = create(<VideoAttachmentControls studentId="student" stableSetId="set" editable inputReady={false}
        ensureSetLog={async () => 'set-log'} buildLogRequest={() => { throw new Error('unused'); }} />);
    });
    await act(async () => {
      renderer.root.findAllByType(FeedbackPressable)
        .find(node => node.props.accessibilityLabel === t('student.videoAttachmentV3Controls.copy009'))!.props.onPress();
    });
    expect(complete).toHaveBeenCalledTimes(1);
    const dialog = renderer.root.findByType(Modal);
    expect(dialog.findAllByType(Text).map(node => node.props.children)).toContain(t('student.videoDelivery.pickAgain'));
  } finally {
    complete.mockRestore();
  }
});

test('all-day capture button uses a video camera before, during and after delivery', async () => {
  await act(async () => {
    renderer = create(<VideoAttachmentControls compact studentId="student" stableSetId="set" editable
      ensureSetLog={async () => 'set-log'} buildLogRequest={() => { throw new Error('unused'); }} />);
  });
  const camera = () => renderer.root.findByType(SetVideoCamera);
  const dispatch = useVideoUploadStore.getState().dispatch;
  expect(camera().props.state).toBe('empty');
  expect(renderer.root.findAllByType(FeedbackPressable)[0].props.style).toMatchObject({ width: 56, height: 52 });
  act(() => {
    dispatch('student', 'set', { type: 'uploadStarted', attachmentId: 'attachment' });
    dispatch('student', 'set', { type: 'setLogReady', setLogId: 'set-log' });
    dispatch('student', 'set', { type: 'progress', progress: 0.42 });
  });
  expect(camera().props.state).toBe('sending');
  expect(renderer.root.findAllByType(FeedbackPressable)[0].props.accessibilityLabel).toBe(t('student.videoUpload.sending'));
  expect(camera().findByType(Path).props.fill).toBe(camera().findByType(Path).props.stroke);
  act(() => { dispatch('student', 'set', { type: 'progress', progress: 1 }); });
  expect(camera().props.state).toBe('sending');
  expect(camera().findByType(Path).props.fill).toBe(camera().findByType(Path).props.stroke);
  act(() => { dispatch('student', 'set', { type: 'succeeded', attachmentId: 'attachment' }); });
  expect(camera().props.state).toBe('delivered');
  expect(camera().findByType(Path).props.fill).toBe(camera().findByType(Path).props.stroke);
});


test.each([
  { compact: true, hosted: false }, { compact: false, hosted: false },
  { compact: true, hosted: true }, { compact: false, hosted: true },
])('opening capture presents one camera window and Back closes it ($compact, $hosted)', async ({ compact, hosted }) => {
  setLocaleOverride('en');
  await AsyncStorage.setItem(VIDEO_UPLOAD_CONSENT_KEY, 'true');
  const controls = <VideoAttachmentControls compact={compact} studentId="student" stableSetId="set" editable
    ensureSetLog={async () => 'set-log'} buildLogRequest={() => { throw new Error('Opening capture must not upload'); }} />;
  await act(async () => {
    renderer = create(hosted ? <OverlayHostProvider>{controls}</OverlayHostProvider> : controls);
  });
  await act(async () => {
    renderer.root.findAll(node => node.props.accessibilityLabel === t('student.videoAttachmentV3Controls.copy001') && node.props.onPress)[0].props.onPress();
  });
  // Native Modal is the window boundary: an empty outer window can cover the recorder's window on Android.
  const windows = renderer.root.findAllByType(Modal).filter(node => node.props.visible);
  expect(windows).toHaveLength(1);
  expect(windows[0].findAllByType(CameraView)).toHaveLength(1);
  await act(async () => { windows[0].props.onRequestClose(); });
  expect(renderer.root.findAllByType(Modal).filter(node => node.props.visible)).toHaveLength(0);
});
