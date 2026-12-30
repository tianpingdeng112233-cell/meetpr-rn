import { registerStudentTelemetry } from '@/analytics/student-action';
import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { ColorSchemeProvider, resolveColors } from '@/design/theme';
import { StatusBar, StyleSheet } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AppState, Modal, Text, View, ToastAndroid, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ExpoModules from 'expo-modules-core';
import * as MediaLibrary from 'expo-media-library';
import { Camera, CameraView } from 'expo-camera';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import Video from 'react-native-video';
import { setLocaleOverride, t } from '@/i18n';
import { sampleEngine } from '../../vbt/sample-engine';
import { speedEngine } from '../../vbt/speed-engine';
import { CameraRecorder, resetLensCacheForTests } from '../CameraRecorder';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { VideoBadgeCard } from '@/features/video-player/VideoBadgeCard';
import { aliasRecordingSource, beginUploadPreparation, uploadPreparationFinished } from '../recording-gallery';
import { saveReplayVideo } from '../gallery-save';
import { deleteLocalVideo } from '../native';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual<{ default: unknown }>('react-native-safe-area-context/jest/mock').default);
jest.mock('../native', () => {
  const native = jest.requireActual<typeof import('../native')>('../native');
  return { ...native, deleteLocalVideo: jest.fn(native.deleteLocalVideo) };
});
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async (_tag: string) => {}),
  deactivateKeepAwake: jest.fn(async (_tag: string) => {}),
}));
const mockSeek = jest.fn();
jest.mock('react-native-video', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return React.forwardRef(function MockVideo(_props, ref) {
    React.useImperativeHandle(ref, () => ({ seek: mockSeek }));
    return null;
  });
});
jest.mock('expo-media-library', () => ({
  getPermissionsAsync: async () => ({ granted: true }),
  Asset: { create: jest.fn() },
}));
const mockStartRate = jest.fn<(rate?: number) => void>();
let mockFinishRecording: ((video: { uri: string }) => void) | undefined;
let mockFailRecording: ((error: Error) => void) | undefined;
const mockStopRecording = jest.fn(() =>
  mockFinishRecording?.({ uri: 'file:///recorded.mp4' }));
jest.mock('expo-camera', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Camera: {
      getCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
      getMicrophonePermissionsAsync: async () => ({ granted: true }),
    },
    CameraView: React.forwardRef(function MockCameraView(_props, ref) {
      React.useImperativeHandle(ref, () => ({
        recordAsync: () => new Promise<{ uri: string }>((resolve, reject) => {
          mockStartRate((_props as { videoFrameRate?: number }).videoFrameRate);
          mockFinishRecording = resolve;
          mockFailRecording = reject;
        }),
        stopRecording: mockStopRecording,
      }));
      return null;
    }),
  };
});

const mockBitmap = { release: jest.fn() };
const mockCapture = jest.fn(async () => mockBitmap);
jest.mock('@/features/video-player/BadgeCaptureHost', () => ({ useBadgeCapture: () => mockCapture, BadgeCaptureHost: 'BadgeCaptureHost' }));
const burnt = 'file:///cache/badged.mp4';
const mockCommit = jest.fn(async (replacement: string | null) => replacement !== null);
const mockMedia = {
  getCameraIdAsync: async (facing: string) => 'selected-' + facing,
  reserveGalleryOriginal: jest.fn(async (_uri: string) => ({ finish: mockCommit, release: jest.fn() })),
  burnBadge: jest.fn(async () => ({ uri: burnt })),
  trimInfo: jest.fn(async (_uri: string) => ({ durationMs: 3000, videoTrackCount: 1, displayWidth: 1080, displayHeight: 1920 })),
  thumbnails: jest.fn(async () => ['file:///cache/thumb.jpg']),
  trim: jest.fn(async () => ({ uri: 'file:///cache/trimmed.mp4', durationMs: 1000 })),
  cancelBadge: jest.fn(async () => {}),
  cancelTrim: jest.fn(async () => {}),
};
let mockRecordingSize = 100;
const mockUnlink = jest.fn();
jest.mock('expo-file-system', () => ({
  File: class {
    uri: string; get exists() { return mockRecordingSize >= 0; } get size() { return mockRecordingSize; }
    constructor(...parts: (string | { uri: string })[]) { this.uri = parts.map(p => typeof p === 'string' ? p : p.uri).join('/'); }
    copy() {} delete() { mockUnlink(this.uri); }
  },
  Paths: { cache: { uri: 'file:///cache/' }, document: { uri: 'file:///documents/' } },
}));
const uri = 'file:///recorded.mp4';
let renderer: ReactTestRenderer;
let changeState: (state: AppStateStatus) => void;
beforeAll(async () => {
  // Pay the first-mount module loading cost here; tests keep Jest's default timeout.
  try {
    await mountCamera();
  } finally {
    await act(async () => { renderer?.unmount(); });
  }
}, 30_000);
beforeEach(async () => {
  jest.clearAllMocks();
  mockRecordingSize = 100;
  await AsyncStorage.clear();
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule').mockReturnValue(mockMedia);
  jest.spyOn(ExpoModules.uuid, 'v4').mockReturnValue('camera-working');
  jest.mocked(MediaLibrary.Asset.create).mockClear();
  setLocaleOverride('en');
  jest.useFakeTimers();
  jest.mocked(deleteLocalVideo).mockClear();
  mockFinishRecording = undefined;
  mockFailRecording = undefined;
  mockStopRecording.mockReset().mockImplementation(() => mockFinishRecording?.({ uri }));
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, callback) => {
    changeState = callback;
    return { remove: jest.fn() };
  });
});
afterEach(() => {
  act(() => renderer?.unmount());
  jest.useRealTimers();
  jest.restoreAllMocks();
  setLocaleOverride(null);
});
const press = async (label: string) => {
  await act(async () => {
    const node = renderer.root.findAll(node =>
      (node.props.accessibilityLabel === label || node.props.label === label) && node.props.onPress)[0];
    expect(node).toBeDefined();
    expect(node.props.disabled).not.toBe(true);
    node.props.onPress();
  });
};
const mountCamera = async (scheme: 'light' | 'dark' = 'light', unmountOnClose = true, badge?: VideoBadgeInfo, prepare = true) => {
  const onUse = jest.fn<(_uri: string, saved: Promise<boolean>) => void>(source => { if (prepare) uploadPreparationFinished(source); });
  const onClose = jest.fn(() => { if (unmountOnClose) renderer.unmount(); });
  await act(async () => {
    renderer = create(<ColorSchemeProvider scheme={scheme}><CameraRecorder badge={badge} onClose={onClose} onUse={onUse} /></ColorSchemeProvider>);
  });
  return { onUse, onClose };
};
const startRecording = async () => {
  await act(async () => { renderer.root.findByType(CameraView).props.onCameraReady(); });
  await press(t('student.cameraRecorderComponents.copy004'));
  act(() => jest.advanceTimersByTime(3000));
  expect(renderer.root.findAllByType(Text).some(node => node.props.children === '00:03')).toBe(true);
};
const completeRecording = async () => {
  await startRecording();
  await press(t('student.cameraRecorderComponents.copy003'));
  expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
};
const changeAppState = async (...states: AppStateStatus[]) => {
  for (const state of states) await act(async () => { changeState(state); });
};

test('switch lenses before recording and again after Retake', async () => {
  await mountCamera();
  const lens = () => renderer.root.findByType(CameraView);
  expect(lens().props.facing).toBe('back');
  await act(async () => lens().props.onCameraReady());
  await press('Switch to front camera');
  expect(lens().props.facing).toBe('front');
  const start = renderer.root.findAll(node => node.props.accessibilityLabel === 'Start recording' && node.props.onPress)[0];
  expect(start.props.disabled).toBe(true);
  await startRecording();
  const backButton = () => renderer.root.findAllByProps({ accessibilityLabel: 'Switch to rear camera' });
  expect(backButton()).toHaveLength(0);
  await press(t('student.cameraRecorderComponents.copy003'));
  expect(backButton()).toHaveLength(0);
  await press(t('student.cameraRecorderView.copy009'));
  expect(lens().props.facing).toBe('front');
  await act(async () => lens().props.onCameraReady());
  await press('Switch to rear camera');
  expect(lens().props.facing).toBe('back');
});

test('a failed lens switch restores the working camera for recording', async () => {
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  const { onClose } = await mountCamera();
  await act(async () => renderer.root.findByType(CameraView).props.onCameraReady());
  await press('Switch to front camera');
  await act(async () => renderer.root.findByType(CameraView).props.onMountError());
  expect(onClose).not.toHaveBeenCalled();
  expect(toast).toHaveBeenCalledWith(t('student.camera.switchFailed'), ToastAndroid.SHORT);
  expect(renderer.root.findByType(CameraView).props.facing).toBe('back');
  expect(renderer.root.findAllByProps({ accessibilityLabel: 'Switch to front camera' })).toHaveLength(0);
  await completeRecording();
});

const squat = { exerciseName: 'Squat', weightKg: 130, reps: 5 };
test('Use hands off the original while burn-in is pending and saves only the finished badge', async () => {
  let finish!: (value: { uri: string }) => void;
  mockMedia.burnBadge.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onUse } = await mountCamera('light', true, squat);
  await completeRecording();
  expect(renderer.root.findAllByType(VideoBadgeCard)).toHaveLength(0);
  act(() => renderer.root.findByProps({ testID: 'trim-video' }).props.onLayout({ nativeEvent: { layout: { width: 360, height: 640 } } }));
  await act(async () => renderer.root.findByType(Video).props.onLoad({ duration: 3, naturalSize: { width: 720, height: 1280 } }));
  expect(renderer.root.findByType(VideoBadgeCard).props).toMatchObject({ form: 'export', info: squat });
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(mockMedia.reserveGalleryOriginal).toHaveBeenCalledWith(uri, 660000, expect.any(String));
  expect(mockMedia.burnBadge).toHaveBeenCalledWith(uri, mockBitmap, 88, 428, 1, expect.any(String));
  expect(MediaLibrary.Asset.create).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  await act(async () => finish({ uri: burnt }));
  expect(mockCommit).toHaveBeenCalledTimes(1);
  expect(mockCommit).toHaveBeenCalledWith(burnt);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  expect(deleteLocalVideo).toHaveBeenCalledWith(burnt);
});

test.each(['failed', 'background'])('a %s burn leaves an original in Photos after handoff', async mode => {
  let fail!: (reason: Error) => void;
  mockMedia.burnBadge.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  const { onUse } = await mountCamera('light', true, squat);
  await completeRecording();
  await press(t('student.allDay.upload'));
  expect(mockMedia.burnBadge).toHaveBeenCalled();
  if (mode === 'background') await changeAppState('background');
  else await act(async () => fail(new Error('encoder')));
  expect(mockMedia.reserveGalleryOriginal).toHaveBeenCalledWith(uri, 660000, expect.any(String));
  expect(mockCommit).toHaveBeenCalledWith(null);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  if (mode === 'background') await act(async () => fail(new Error('cancelled')));
  expect(mockCommit).toHaveBeenCalledTimes(1);
});

test('a disabled Photos switch skips capture, burn and gallery writes', async () => {
  await AsyncStorage.setItem('training.video.saveToPhotos.v1', 'false');
  const { onUse } = await mountCamera('light', true, squat);
  await completeRecording();
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(await onUse.mock.calls[0][1]).toBe(false);
  expect(mockCapture).not.toHaveBeenCalled();
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
  expect(MediaLibrary.Asset.create).not.toHaveBeenCalled();
});

test('camera appearance keeps the screen awake through recording and Stop releases it before review', async () => {
  await mountCamera();
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  expect(tag).toEqual(expect.stringMatching(/^training-camera:/));
  await startRecording();
  expect(deactivateKeepAwake).not.toHaveBeenCalled();
  mockStopRecording.mockImplementationOnce(() => undefined);
  await press(t('student.cameraRecorderComponents.copy003'));
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  await act(async () => { mockFinishRecording?.({ uri }); });
  expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
});

test.each(['Close camera', 'system back', 'camera error'])('%s releases keep-awake even before the parent unmounts', async action => {
  const { onClose } = await mountCamera('light', false);
  await startRecording();
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  mockStopRecording.mockImplementationOnce(() => undefined);
  if (action === 'Close camera') await press(t('student.cameraRecorderComponents.copy011'));
  else if (action === 'system back') await act(async () => { renderer.root.findByType(Modal).props.onRequestClose(); });
  else await act(async () => { renderer.root.findByType(CameraView).props.onMountError(); });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  await changeAppState('background', 'active');
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
});

test('background releases keep-awake and returning to idle capture acquires a new tag', async () => {
  await mountCamera();
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  await changeAppState('background');
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  await changeAppState('active');
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(2);
  const nextTag = jest.mocked(activateKeepAwakeAsync).mock.calls[1][0];
  expect(nextTag).not.toBe(tag);
  await act(async () => { renderer.unmount(); });
  expect(deactivateKeepAwake).toHaveBeenCalledWith(nextTag);
});

test('denied camera permission releases keep-awake', async () => {
  jest.mocked(Camera.getCameraPermissionsAsync).mockResolvedValueOnce({ granted: false } as Awaited<ReturnType<typeof Camera.getCameraPermissionsAsync>>);
  await mountCamera();
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledWith(jest.mocked(activateKeepAwakeAsync).mock.calls[0][0]);
});

test('the recording time limit releases keep-awake before native completion', async () => {
  await mountCamera();
  await startRecording();
  mockStopRecording.mockImplementationOnce(() => undefined);
  act(() => jest.advanceTimersByTime(117_000));
  expect(mockStopRecording).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledWith(jest.mocked(activateKeepAwakeAsync).mock.calls[0][0]);
});

test.each([false, true])('unmount releases the camera keep-awake tag (recording: %s)', async recording => {
  await mountCamera();
  if (recording) await startRecording();
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  await act(async () => { renderer.unmount(); });
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
});

test('a recording failure releases keep-awake and a new recording acquires a fresh tag', async () => {
  await mountCamera();
  await startRecording();
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  await act(async () => { mockFailRecording?.(new Error('Camera interrupted')); });
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(1);
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  await startRecording();
  const nextTag = jest.mocked(activateKeepAwakeAsync).mock.calls[1][0];
  expect(nextTag).not.toBe(tag);
  await press(t('student.cameraRecorderComponents.copy003'));
  expect(deactivateKeepAwake).toHaveBeenCalledWith(nextTag);
});

test('native completion releases keep-awake, review stays released, and Retry acquires a fresh tag', async () => {
  await mountCamera();
  await startRecording();
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  await act(async () => { mockFinishRecording?.({ uri }); });
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  await changeAppState('background', 'active');
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(1);
  await press(t('student.cameraRecorderView.copy009'));
  expect(activateKeepAwakeAsync).toHaveBeenCalledTimes(2);
  const nextTag = jest.mocked(activateKeepAwakeAsync).mock.calls[1][0];
  expect(nextTag).not.toBe(tag);
  await act(async () => { renderer.unmount(); });
  expect(deactivateKeepAwake).toHaveBeenCalledWith(nextTag);
});

test('activation completing after unmount is released without touching a reopened camera', async () => {
  let finishActivation!: () => void;
  jest.mocked(activateKeepAwakeAsync).mockImplementationOnce(() => new Promise<void>(resolve => { finishActivation = resolve; }));
  await mountCamera();
  const tag = jest.mocked(activateKeepAwakeAsync).mock.calls[0][0];
  await act(async () => { renderer.unmount(); });
  expect(deactivateKeepAwake).toHaveBeenCalledWith(tag);
  await mountCamera();
  const nextTag = jest.mocked(activateKeepAwakeAsync).mock.calls[1][0];
  expect(nextTag).not.toBe(tag);
  await act(async () => { finishActivation(); });
  expect(deactivateKeepAwake).toHaveBeenCalledTimes(2);
  expect(deactivateKeepAwake).toHaveBeenLastCalledWith(tag);
  expect(deactivateKeepAwake).not.toHaveBeenCalledWith(nextTag);
  await act(async () => { renderer.unmount(); });
  expect(deactivateKeepAwake).toHaveBeenCalledWith(nextTag);
});

test('keep-awake native failures are handled and cleanup is attempted', async () => {
  jest.mocked(activateKeepAwakeAsync).mockRejectedValueOnce(new Error('Activity unavailable'));
  jest.mocked(deactivateKeepAwake).mockRejectedValueOnce(new Error('Activity unavailable'));
  await mountCamera();
  expect(deactivateKeepAwake).toHaveBeenCalledWith(jest.mocked(activateKeepAwakeAsync).mock.calls[0][0]);
});

test.each<[string, AppStateStatus[]]>([
  ['no interruption control', []],
  ['inactive-only control', ['inactive', 'active']],
  ['background and return', ['background', 'active']],
  ['background alone', ['background']],
])('%s: completed preview and file survive for Use', async (_label, states) => {
  const { onUse } = await mountCamera();
  await completeRecording();
  const preview = renderer.root.findByType(Video);
  await changeAppState(...states);
  expect(renderer.root.findByType(Video)).toBe(preview);
  expect(preview.props.source.uri).toBe(uri);
  expect(preview.props.controls).not.toBe(true);
  expect(renderer.root.findAll(node => node.props.label === t('student.cameraRecorderView.copy009')).length).toBeGreaterThan(0);
  expect(renderer.root.findAllByType(Text).some(node => node.props.children === '00:00')).toBe(false);
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
  await press(t('student.allDay.upload'));
  expect(onUse).toHaveBeenCalledTimes(1);
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  act(() => renderer.unmount());
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
});

test.each([false, true])('background stops recording and returns the retained clip to review (late completion: %s)', async (lateCompletion) => {
  const { onUse } = await mountCamera();
  await startRecording();
  if (lateCompletion) mockStopRecording.mockImplementationOnce(() => undefined);
  await changeAppState('background');
  expect(mockStopRecording).toHaveBeenCalledTimes(1);
  expect(renderer.root.findAllByType(Video)).toHaveLength(0);
  await changeAppState('active');
  if (lateCompletion) await act(async () => { mockFinishRecording?.({ uri }); });
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
  expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
  expect(onUse).not.toHaveBeenCalled();
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(uri);
});

test('Retry after returning from background deletes the old file and allows a new recording', async () => {
  const { onUse } = await mountCamera();
  await completeRecording();
  await changeAppState('background', 'active');
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
  await press(t('student.cameraRecorderView.copy009'));
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
  expect(renderer.root.findAllByType(Video)).toHaveLength(0);
  await startRecording();
  const nextUri = 'file:///retake.mp4';
  mockStopRecording.mockImplementationOnce(() => mockFinishRecording?.({ uri: nextUri }));
  await press(t('student.cameraRecorderComponents.copy003'));
  expect(renderer.root.findByType(Video).props.source.uri).toBe(nextUri);
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(nextUri);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  act(() => renderer.unmount());
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(nextUri);
});

test.each(['Close camera', 'system back', 'parent unmount'])('%s cleans up an unused preview after returning from background', async (action) => {
  const { onUse, onClose } = await mountCamera();
  await completeRecording();
  await changeAppState('background', 'active');
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
  if (action === 'Close camera') {
    await press(t('student.cameraRecorderComponents.copy011'));
    expect(onClose).toHaveBeenCalledTimes(1);
  } else if (action === 'system back') {
    act(() => renderer.root.findByType(Modal).props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(1);
  } else {
    act(() => renderer.unmount());
  }
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
  expect(onUse).not.toHaveBeenCalled();
});

test.each(['Close camera', 'system back'])('%s closes capture and cleans up an in-flight recording', async action => {
  const { onUse, onClose } = await mountCamera();
  await startRecording();
  if (action === 'Close camera') await press(t('student.cameraRecorderComponents.copy011'));
  else await act(async () => { renderer.root.findByType(Modal).props.onRequestClose(); });
  expect(onClose).toHaveBeenCalledTimes(1);
  // Native camera unmount may settle recordAsync after React has cleared its ref.
  await act(async () => { mockFinishRecording?.({ uri }); });
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
  expect(onUse).not.toHaveBeenCalled();
});

test('review shows the shared timeline and Selected without Edit, Duration or native controls', async () => {
  await mountCamera();
  await completeRecording();
  const labels = renderer.root.findAllByType(Text).map(node => node.props.children);
  expect(labels).toContain('Selected 0:03');
  expect(labels).not.toContain(t('student.cameraRecorderComponents.copy009'));
  expect(labels).not.toContain('Duration 00:03');
  expect(renderer.root.findByType(Video).props.disableFocus).toBe(true);
  expect(renderer.root.findByType(Video).props.controls).not.toBe(true);
  expect(renderer.root.findByType(Video).props.paused).toBe(false);
});

const adjust = async (edge: 'start' | 'end', actionName = 'increment') => {
  await act(async () => { renderer.root.findAllByType(View).find(n => n.props.accessibilityLabel === t(
    edge === 'start' ? 'student.videoTrimTimeline.copy003' : 'student.videoTrimTimeline.copy004'))!
    .props.onAccessibilityAction({ nativeEvent: { actionName } }); });
};
const loadReview = async () => {
  await act(async () => { renderer.root.findByType(Video).props.onLoad({ duration: 3 }); });
};

test('moving handles then Use exports the selected range, saves that file to Photos and releases the original', async () => {
  const { onUse } = await mountCamera();
  await completeRecording();
  await loadReview();
  await adjust('start');
  await adjust('end', 'decrement');
  await press(t('student.allDay.upload'));
  expect(mockMedia.trim).toHaveBeenCalledWith(expect.any(String), 1000, 2000);
  expect(MediaLibrary.Asset.create).toHaveBeenCalledWith('file:///cache/trimmed.mp4');
  expect(onUse.mock.calls[0][0]).toBe('file:///cache/trimmed.mp4');
  expect(await onUse.mock.calls[0][1]).toBe(true);
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
  expect(deleteLocalVideo).toHaveBeenCalledWith('file:///cache/thumb.jpg');
  expect(await AsyncStorage.getItem('training.video.trimHintDismissed.v1')).toBe('true');
  act(() => renderer.unmount());
  expect(deleteLocalVideo).not.toHaveBeenCalledWith('file:///cache/trimmed.mp4');
});

test('upload cleanup of a trimmed handoff waits until gallery publication has finished', async () => {
  const trimmed = 'file:///cache/trimmed.mp4';
  let finish!: () => void;
  mockCommit.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(true); }));
  const { onUse } = await mountCamera('light', true, squat);
  await completeRecording();
  await loadReview();
  await adjust('start');
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(trimmed);
  expect(mockCommit).toHaveBeenCalledWith(burnt);
  act(() => renderer.unmount());
  deleteLocalVideo(trimmed);
  expect(mockUnlink).not.toHaveBeenCalledWith(trimmed);
  await act(async () => finish());
  expect(await onUse.mock.calls[0][1]).toBe(true);
  expect(mockUnlink).toHaveBeenCalledWith(trimmed);
  expect(mockUnlink).toHaveBeenCalledWith(burnt);
});

test('review Play loops within the selection, ignores stale progress and preserves paused bounds across background', async () => {
  await mountCamera();
  await completeRecording();
  await loadReview();
  await adjust('start');
  await adjust('end', 'decrement');
  expect(renderer.root.findByType(Video).props.paused).toBe(true);
  await changeAppState('background', 'active');
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).toContain('Selected 0:01');
  await press(t('student.videoTrimView.copy005'));
  expect(mockSeek).toHaveBeenLastCalledWith(1, 0);
  await act(async () => { renderer.root.findByType(Video).props.onProgress({ currentTime: 3 }); });
  expect(renderer.root.findByType(Video).props.paused).toBe(false);
  await act(async () => { renderer.root.findByType(Video).props.onSeek({ seekTime: 1 }); });
  await act(async () => { renderer.root.findByType(Video).props.onProgress({ currentTime: 2 }); });
  expect(mockSeek).toHaveBeenLastCalledWith(1, 0);
  expect(renderer.root.findByType(Video).props.paused).toBe(false);
  await press(t('student.videoTrimView.copy004'));
  expect(renderer.root.findByType(Video).props.paused).toBe(true);
});

test('hint bubble closes for this review only, while do-not-remind persists across reviews', async () => {
  await mountCamera();
  await completeRecording();
  const hint = () => renderer.root.findAllByType(Text).find(n => n.props.children === t('student.cameraRecorderComponents.copy007'));
  expect(hint()).toBeDefined();
  expect(hint()!.props.numberOfLines).toBe(3);
  expect(hint()!.props.ellipsizeMode).not.toBe('tail');
  await press(t('student.cameraRecorderView.copy005'));
  expect(hint()).toBeUndefined();
  expect(await AsyncStorage.getItem('training.video.trimHintDismissed.v1')).toBeNull();
  await press(t('student.cameraRecorderView.copy009'));
  await completeRecording();
  expect(hint()).toBeDefined();
  await press(t('student.cameraRecorderComponents.copy008'));
  expect(hint()).toBeUndefined();
  act(() => renderer.unmount());
  await mountCamera();
  await completeRecording();
  expect(hint()).toBeUndefined();
});

test('export locks Retry, Close, back, handles, Play and Photos until completion', async () => {
  let finish!: (value: { uri: string; durationMs: number }) => void;
  mockMedia.trim.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onUse, onClose } = await mountCamera();
  await completeRecording();
  await loadReview();
  await adjust('start');
  await press(t('student.allDay.upload'));
  for (const label of [t('student.cameraRecorderView.copy009'), t('student.cameraRecorderComponents.copy011'), t('student.videoTrimView.copy005')]) {
    const button = renderer.root.findAll(n => (n.props.label === label || n.props.accessibilityLabel === label) && n.props.onPress)[0];
    expect(button.props.disabled).toBe(true);
    await act(async () => { button.props.onPress(); });
  }
  await act(async () => { renderer.root.findByType(Modal).props.onRequestClose(); });
  await adjust('start');
  expect(onClose).not.toHaveBeenCalled();
  expect(onUse).not.toHaveBeenCalled();
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).toContain('Selected 0:02');
  const photos = renderer.root.findAll(n => n.props.accessibilityLabel === t('student.cameraRecorderComponents.copy006') && n.props.onValueChange)[0];
  expect(photos.props.disabled).toBe(true);
  await act(async () => { photos.props.onValueChange(false); });
  await act(async () => { finish({ uri: 'file:///cache/trimmed.mp4', durationMs: 2000 }); });
  expect(MediaLibrary.Asset.create).toHaveBeenCalledWith('file:///cache/trimmed.mp4');
  expect(onUse).toHaveBeenCalledTimes(1);
});

test.each(['metadata', 'thumbnails'])('%s preparation failure hides trim tools and Use delivers the original', async stage => {
  if (stage === 'metadata') mockMedia.trimInfo.mockRejectedValueOnce(new Error('unreadable'));
  else mockMedia.thumbnails.mockRejectedValueOnce(new Error('unreadable frame'));
  const { onUse } = await mountCamera();
  await completeRecording();
  expect(renderer.root.findAllByType(View).filter(n => n.props.accessibilityLabel === t('student.videoTrimTimeline.copy002'))).toHaveLength(0);
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).not.toContain(t('student.cameraRecorderComponents.copy007'));
  await press(t('student.allDay.upload'));
  expect(mockMedia.trim).not.toHaveBeenCalled();
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(await onUse.mock.calls[0][1]).toBe(true);
});

test('Retry resets the previous selection and keeps handles disabled while the next clip is preparing', async () => {
  await mountCamera();
  await completeRecording();
  await loadReview();
  await adjust('start');
  await press(t('student.cameraRecorderView.copy009'));
  let finish!: (value: Awaited<ReturnType<typeof mockMedia.trimInfo>>) => void;
  mockMedia.trimInfo.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await completeRecording();
  const handle = () => renderer.root.findAllByType(View).find(n => n.props.accessibilityLabel === t('student.videoTrimTimeline.copy003'))!;
  expect(handle().props.accessibilityState.disabled).toBe(true);
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).not.toContain('Selected 0:02');
  await act(async () => { finish({ durationMs: 3000, videoTrackCount: 1, displayWidth: 1080, displayHeight: 1920 }); });
  expect(handle().props.accessibilityState.disabled).toBe(true);
  await loadReview();
  expect(handle().props.accessibilityState.disabled).toBe(false);
});

test('Use during thumbnail preparation delivers the original and cleans late thumbnails without exporting', async () => {
  let finish!: (images: string[]) => void;
  mockMedia.thumbnails.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onUse } = await mountCamera();
  await completeRecording();
  await loadReview();
  const handle = renderer.root.findAllByType(View).find(n => n.props.accessibilityLabel === t('student.videoTrimTimeline.copy003'))!;
  expect(handle.props.accessibilityState.disabled).toBe(true);
  await press(t('student.allDay.upload'));
  expect(mockMedia.trim).not.toHaveBeenCalled();
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  expect(await AsyncStorage.getItem('training.video.trimHintDismissed.v1')).toBeNull();
  await act(async () => { finish(['file:///cache/late-thumb.jpg']); });
  expect(deleteLocalVideo).toHaveBeenCalledWith('file:///cache/late-thumb.jpg');
});

test('export failure keeps the source and range, reports the existing error and retries Use', async () => {
  const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
  mockMedia.trim.mockRejectedValueOnce(new Error('encoder failed'));
  const { onUse } = await mountCamera();
  await completeRecording();
  await loadReview();
  await adjust('start');
  await press(t('student.allDay.upload'));
  expect(toast).toHaveBeenCalledWith(t('student.cameraRecorderView.copy011'), ToastAndroid.LONG);
  expect(onUse).not.toHaveBeenCalled();
  expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).toContain('Selected 0:02');
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
  expect(await AsyncStorage.getItem('training.video.trimHintDismissed.v1')).toBeNull();
  await press(t('student.allDay.upload'));
  expect(mockMedia.trim).toHaveBeenCalledTimes(2);
  expect(mockMedia.trim).toHaveBeenLastCalledWith(expect.any(String), 1000, 3000);
  expect(onUse).toHaveBeenCalledTimes(1);
});

test.each(['Retry', 'Close', 'unmount'])('%s cleans review work files and late thumbnail results', async action => {
  let finish!: (images: string[]) => void;
  mockMedia.thumbnails.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onUse } = await mountCamera();
  await completeRecording();
  const work = mockMedia.trimInfo.mock.calls[0][0];
  if (action === 'Retry') await press(t('student.cameraRecorderView.copy009'));
  else if (action === 'Close') await press(t('student.cameraRecorderComponents.copy011'));
  else act(() => renderer.unmount());
  await act(async () => { finish(['file:///cache/late-thumb.jpg']); });
  expect(mockMedia.cancelTrim).toHaveBeenCalledWith(work);
  expect(deleteLocalVideo).toHaveBeenCalledWith(work);
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
  expect(deleteLocalVideo).toHaveBeenCalledWith('file:///cache/late-thumb.jpg');
  expect(onUse).not.toHaveBeenCalled();
});

test('unmount during trim cancels work, reclaims the output and never delivers it', async () => {
  let finishExport!: (value: { uri: string; durationMs: number }) => void;
  mockMedia.trim.mockImplementationOnce(() => new Promise(resolve => { finishExport = resolve; }));
  const { onUse } = await mountCamera();
  await completeRecording();
  await loadReview();
  await adjust('start');
  await press(t('student.allDay.upload'));
  act(() => renderer.unmount());
  await act(async () => {
    finishExport({ uri: 'file:///cache/trimmed.mp4', durationMs: 2000 });
  });
  expect(mockMedia.cancelTrim).toHaveBeenCalledTimes(1);
  expect(deleteLocalVideo).toHaveBeenCalledWith('file:///cache/trimmed.mp4');
  expect(deleteLocalVideo).toHaveBeenCalledWith('file:///cache/thumb.jpg');
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
  expect(onUse).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('training.video.trimHintDismissed.v1')).toBeNull();
});

test('untouched Use does not export or suppress the hint and hands off only the original', async () => {
  const { onUse } = await mountCamera();
  await completeRecording();
  await loadReview();
  await press(t('student.allDay.upload'));
  expect(mockMedia.trim).not.toHaveBeenCalled();
  expect(MediaLibrary.Asset.create).toHaveBeenCalledWith(uri);
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  expect(deleteLocalVideo).toHaveBeenCalledWith('file:///cache/thumb.jpg');
  expect(deleteLocalVideo).not.toHaveBeenCalledWith(uri);
  expect(await AsyncStorage.getItem('training.video.trimHintDismissed.v1')).toBeNull();
});

test('pausing during preparation stays paused when metadata becomes ready', async () => {
  let finish!: (value: Awaited<ReturnType<typeof mockMedia.trimInfo>>) => void;
  mockMedia.trimInfo.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await mountCamera();
  await completeRecording();
  await press(t('student.videoTrimView.copy004'));
  await act(async () => { finish({ durationMs: 3000, videoTrackCount: 1, displayWidth: 1080, displayHeight: 1920 }); });
  expect(renderer.root.findByType(Video).props.paused).toBe(true);
});


test.each(['light', 'dark'] as const)('trim presentation uses %s theme tokens and icon-only playback', async scheme => {
  await mountCamera(scheme);
  await completeRecording();
  await loadReview();
  await press(t('student.videoTrimView.copy004'));
  const colors = resolveColors(scheme);
  const node = (id: string) => renderer.root.findAll(n => n.props.testID === id)[0];
  const style = (id: string) => StyleSheet.flatten(node(id).props.style);
  expect(style('trim-page').backgroundColor).toBe(colors.bgBase);
  expect(style('trim-header').backgroundColor).toBe(colors.bgBase);
  expect(style('trim-video').backgroundColor).toBe(colors.chatImageBackground);
  expect(style('trim-play-button').backgroundColor).toBe(colors.numberPadScrim);
  expect(node('trim-play-icon').props.color).toBe(colors.inkOnCTAFill);
  expect(style('trim-playhead')).toMatchObject({ backgroundColor: colors.inkOnCTAFill, borderColor: colors.borderStrong });
  expect(style('trim-outside-start')).toMatchObject({ backgroundColor: colors.bgBase, opacity: 0.62 });
  expect(style('trim-selection').borderColor).toBe(colors.gold500);
  expect(renderer.root.findByType(StatusBar).props.barStyle).toBe(scheme === 'dark' ? 'light-content' : 'dark-content');
  const texts = renderer.root.findAllByType(Text).map(n => n.props.children);
  expect(texts).not.toContain(t('student.videoTrimView.copy004'));
  expect(texts).not.toContain(t('student.videoTrimView.copy005'));
  act(() => renderer.root.findAllByType(View).find(n => n.props.onLayout && n.props.style?.height === 64)!.props.onLayout({ nativeEvent: { layout: { width: 444 } } }));
  const scrubber = node('trim-scrubber');
  const touch = { nativeEvent: { pageX: 322, locationX: 222 } };
  mockSeek.mockClear();
  act(() => { expect(scrubber.props.onStartShouldSetResponder(touch)).toBe(true); scrubber.props.onResponderGrant(touch); });
  expect(mockSeek).toHaveBeenCalledTimes(1);
  expect(renderer.root.findByType(Video).props.paused).toBe(true);
  expect(style('trim-time-bubble').backgroundColor).toBe(colors.gold500);
  expect(node('trim-time-bubble').findAllByType(Text)[0].props.style.color).toBe(colors.inkOnGold);
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).not.toContain(t('student.cameraRecorderComponents.copy007'));
  act(() => scrubber.props.onResponderRelease(touch));
  expect(renderer.root.findAllByProps({ testID: 'trim-time-bubble' })).toHaveLength(0);
  expect(renderer.root.findAllByType(Text).map(n => n.props.children)).toContain(t('student.cameraRecorderComponents.copy007'));
});

test('a failed Photos save never claims the camera video has an album backup', async () => {
  jest.mocked(MediaLibrary.Asset.create).mockRejectedValueOnce(new Error('Photos write failed'));
  const { onUse } = await mountCamera();
  await completeRecording();
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(await onUse.mock.calls[0][1]).toBe(false);
});

test('empty badge hands off during a slow gallery write and reports the actual outcome', async () => {
  let finish!: () => void;
  jest.mocked(MediaLibrary.Asset.create).mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({} as never); }));
  const { onUse } = await mountCamera('light', true, { setOrdinal: 2 });
  await completeRecording();
  await press(t('student.allDay.upload'));
  expect(onUse.mock.calls[0][0]).toBe(uri);
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
  expect(MediaLibrary.Asset.create).toHaveBeenCalledWith(uri);
  act(() => renderer.unmount());
  finish();
  expect(await onUse.mock.calls[0][1]).toBe(true);
});

test('recording waits for upload preparation and replay joins the same gallery publication', async () => {
  const { onUse } = await mountCamera('light', true, squat, false);
  await completeRecording();
  await press(t('student.allDay.upload'));
  expect(onUse).toHaveBeenCalled();
  expect(mockMedia.reserveGalleryOriginal).toHaveBeenCalled();
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
  aliasRecordingSource(uri, 'file:///prepared');
  const replay = saveReplayVideo('file:///prepared', squat, mockCapture, async () => true);
  await act(async () => uploadPreparationFinished('file:///prepared'));
  await replay;
  expect(mockMedia.burnBadge).toHaveBeenCalledTimes(1);
  expect(mockCommit).toHaveBeenCalledTimes(1);
  expect(MediaLibrary.Asset.create).not.toHaveBeenCalled();
});

test('the wait cap publishes the staged original during upload preparation and skips a late burn', async () => {
  const { onUse } = await mountCamera('light', true, squat, false);
  await completeRecording();
  await press(t('student.allDay.upload'));
  // Waiting for upload preparation does not spend the 60 s burn budget.
  await act(async () => jest.advanceTimersByTime(60_001));
  expect(mockCommit).not.toHaveBeenCalled();
  await act(async () => jest.advanceTimersByTime(600_000));
  expect(mockCommit).toHaveBeenCalledWith(null);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
});

test('a burn that starts after a long upload wait still gets its full budget and saves the badged clip', async () => {
  let finish!: (result: { uri: string }) => void;
  mockMedia.burnBadge.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onUse } = await mountCamera('light', true, squat, false);
  await completeRecording();
  await press(t('student.allDay.upload'));
  await act(async () => jest.advanceTimersByTime(90_000));
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
  await act(async () => uploadPreparationFinished(uri));
  expect(mockMedia.burnBadge).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(59_000));
  expect(mockMedia.cancelBadge).not.toHaveBeenCalled();
  await act(async () => finish({ uri: burnt }));
  expect(mockCommit.mock.calls).toEqual([[burnt]]);
  expect(await onUse.mock.calls[0][1]).toBe(true);
});

test('a stalled foreground burn is cancelled by its watchdog and a late output is discarded', async () => {
  let finish!: (result: { uri: string }) => void;
  mockMedia.burnBadge.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { onUse } = await mountCamera('light', true, squat);
  await completeRecording();
  await press(t('student.allDay.upload'));
  await act(async () => jest.advanceTimersByTime(60_001));
  expect(mockMedia.cancelBadge).toHaveBeenCalledTimes(1);
  expect(mockCommit.mock.calls).toEqual([[null]]);
  expect(await onUse.mock.calls[0][1]).toBe(true);
  await act(async () => finish({ uri: burnt }));
  expect(mockCommit.mock.calls).toEqual([[null]]);
  expect(deleteLocalVideo).toHaveBeenCalledWith(burnt);
});

test('replay waits for the recording then exports the revised RPE exactly once', async () => {
  await mountCamera('light', true, squat, false);
  await completeRecording();
  await press(t('student.allDay.upload'));
  const updated = { ...squat, rpe: 9 };
  const first = saveReplayVideo(uri, updated, mockCapture, async () => true);
  const second = saveReplayVideo(uri, updated, mockCapture, async () => true);
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
  await act(async () => uploadPreparationFinished(uri));
  await Promise.all([first, second]);
  expect(mockCommit.mock.calls).toEqual([[burnt]]);
  expect(mockCapture).toHaveBeenLastCalledWith(updated, expect.any(Number), expect.anything());
  expect(MediaLibrary.Asset.create).toHaveBeenCalledTimes(1);
  expect(MediaLibrary.Asset.create).toHaveBeenCalledWith(burnt);
});

test('manual replay also waits for an upload when the recording Photos switch was off', async () => {
  const finish = beginUploadPreparation(uri);
  const replay = saveReplayVideo(uri, squat, mockCapture, async () => true);
  await act(async () => {});
  expect(mockMedia.burnBadge).not.toHaveBeenCalled();
  finish();
  await replay;
  expect(mockMedia.burnBadge).toHaveBeenCalledTimes(1);
});

test.each([0, -1])('interrupted recording with empty or missing output (%i) takes the recording failure path', async size => {
  await mountCamera();
  await startRecording();
  mockRecordingSize = size;
  await changeAppState('background', 'active');
  expect(renderer.root.findAllByType(Video)).toHaveLength(0);
  expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain(t('student.cameraRecorderView.copy008'));
});

test('a rejected native recording never counts as a start and a usable clip keeps the original start time',async()=>{
  const events:{stage:unknown;at?:number}[]=[];
  registerStudentTelemetry({scope:()=> 'owner',emit:(event,at?:number)=> {
    if (event.action==='camera') events.push({stage:event.stage,at});
  }});
  try {
    await mountCamera();
    await act(async()=> {renderer.root.findByType(CameraView).props.onCameraReady();});
    await press(t('student.cameraRecorderComponents.copy004'));
    await act(async()=> {mockFailRecording?.(Error('rejected'));});
    expect(events.map(e=>e.stage)).toEqual(['open','ready','failed']);
    const start = Date.now();
    await completeRecording();
    expect(events.filter(e=>e.stage==='start')).toEqual([{stage:'start',at:start}]);
  } finally { registerStudentTelemetry({scope:()=>undefined,emit:()=>{}}); }
});

test('145 camera measures the original selection, then Use hands off only its trim and result', async () => {
  const engine = jest.spyOn(speedEngine, 'analyse').mockImplementation(sampleEngine('normal', async () => {}).analyse);
  const onUse = jest.fn();
  const target = { studentId: 'student', stableSetId: 'set', lift: 'squat' as const, exerciseId: 'squat', ordinal: 1 };
  await act(async () => {
    renderer = create(<ColorSchemeProvider scheme="light"><CameraRecorder badge={squat} speedSet={target}
      onClose={() => {}} onUse={onUse} /></ColorSchemeProvider>);
  });
  await completeRecording();
  await loadReview();
  await adjust('start');
  await press(t('vbt.start'));
  await press(t('vbt.ok'));
  const frame = renderer.root.findAllByType(Video).at(-1)!;
  mockSeek.mockClear();
  act(() => {
    frame.props.onLoad?.({ naturalSize: { width: 720, height: 1280 } } as never);
    frame.props.onReadyForDisplay?.();
  });
  expect(mockSeek).toHaveBeenCalledTimes(1);
  const seekTime = mockSeek.mock.calls[0][0] as number;
  expect(seekTime).toBeCloseTo(3 - 1 / 30, 5);
  act(() => frame.props.onSeek?.({ seekTime, currentTime: seekTime }));
  await press(t('vbt.measure'));
  expect(engine.mock.calls[0][0]).toMatchObject({ uri, circle: { time: seekTime }, startSeconds: 1, endSeconds: 3 });
  expect(renderer.root.findAllByType(Video).at(-1)!.props.source).toEqual({ uri, cropStart: 1000, cropEnd: 3000 });
  await press(t('vbt.done'));
  expect(onUse).not.toHaveBeenCalled();
  expect(renderer.root.findAllByProps({ accessibilityLabel: t('vbt.results') }).length).toBeGreaterThan(0);
  await press(t('student.allDay.upload'));
  expect(onUse).toHaveBeenCalledWith('file:///cache/trimmed.mp4', expect.any(Promise),
    expect.objectContaining({ lift: 'squat', reps: 5, startSeconds: 1, endSeconds: 3 }));
  expect(onUse.mock.calls[0][2]).not.toHaveProperty('uri');
  expect(deleteLocalVideo).toHaveBeenCalledWith(uri);
});

test('Global opens and flips the same default CameraView without waiting for either probe', async () => {
  jest.replaceProperty(jest.requireActual<typeof import('@/config/build-track')>('@/config/build-track'), 'BUILD_TRACK', 'global');
  const getCameraIdAsync = jest.fn(() => new Promise(() => {}));
  const cameraFrameRate = jest.fn();
  jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
    .mockReturnValue({ ...mockMedia, getCameraIdAsync, cameraFrameRate });
  await mountCamera();
  const view = renderer.root.findByType(CameraView);
  expect(view.props).not.toHaveProperty('videoFrameRate');
  await act(async () => view.props.onCameraReady());
  await press('Switch to front camera');
  expect(renderer.root.findByType(CameraView)).toBe(view);
  expect(view.props.facing).toBe('front');
  expect(view.props).not.toHaveProperty('videoFrameRate');
  await completeRecording();
  expect(mockStartRate.mock.calls).toEqual([[undefined]]);
  expect(getCameraIdAsync).not.toHaveBeenCalled();
  expect(cameraFrameRate).not.toHaveBeenCalled();
});

describe('CN camera frame rate', () => {
  beforeEach(() => {
    resetLensCacheForTests();
    jest.replaceProperty(jest.requireActual<typeof import('@/config/build-track')>('@/config/build-track'), 'BUILD_TRACK', 'china');
  });

  test('review reads the recorded original and confirms that URI before handing off a trim', async () => {
    const sampleFrameRate = jest.fn(async (_uri: string) => 60);
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, sampleFrameRate });
    const onConfirm = jest.fn();
    const onUse = jest.fn();
    registerStudentTelemetry({ scope: () => 'owner', emit: () => {} });
    try {
      await AsyncStorage.setItem('training.video.saveToPhotos.v1', 'false');
      await act(async () => {
        renderer = create(<ColorSchemeProvider scheme="light"><CameraRecorder
          onClose={() => {}} onConfirm={onConfirm} onUse={onUse} /></ColorSchemeProvider>);
      });
      await completeRecording();
      expect(sampleFrameRate.mock.calls).toEqual([[uri]]);
      expect(onConfirm).not.toHaveBeenCalled();
      await loadReview();
      await adjust('start');
      await press(t('student.allDay.upload'));
      expect(onConfirm.mock.calls).toEqual([[uri]]);
      expect(onUse).toHaveBeenCalledWith('file:///cache/trimmed.mp4', expect.any(Promise));
    } finally {
      registerStudentTelemetry({ scope: () => undefined, emit: () => {} });
    }
  });

  test('only the capable lens gets a rate, and a failed 60 fps mount silently reopens at defaults', async () => {
    const cameraFrameRate = jest.fn(async (lens: string) => lens === 'selected-front' ? 60 : null);
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, cameraFrameRate });
    const { onClose } = await mountCamera();
    const lens = () => renderer.root.findByType(CameraView);
    expect(lens().props).not.toHaveProperty('videoFrameRate');
    await act(async () => lens().props.onCameraReady());
    await press('Switch to front camera');
    expect(lens().props).toMatchObject({ facing: 'front', videoFrameRate: 60, videoQuality: '720p', videoBitrate: 2_750_000 });
    await act(async () => lens().props.onMountError());
    expect(onClose).not.toHaveBeenCalled();
    expect(lens().props.facing).toBe('front');
    expect(lens().props).not.toHaveProperty('videoFrameRate');
    await act(async () => lens().props.onCameraReady());
    await press('Switch to rear camera');
    expect(lens().props).not.toHaveProperty('videoFrameRate');
    expect(cameraFrameRate.mock.calls).toEqual([['selected-back'], ['selected-front']]);
    act(() => renderer.unmount());
    await mountCamera();
    expect(lens().props).not.toHaveProperty('videoFrameRate');
    await act(async () => lens().props.onCameraReady());
    await press('Switch to front camera');
    expect(lens().props.videoFrameRate).toBe(60);
    expect(cameraFrameRate).toHaveBeenCalledTimes(2);
  });

  test.each(['timeout', 'exception'])('a probe %s uses defaults only until the next open', async failure => {
    const cameraFrameRate = jest.fn(async () => 60);
    if (failure === 'timeout') cameraFrameRate.mockImplementationOnce(() => new Promise(() => {}));
    else cameraFrameRate.mockRejectedValueOnce(new Error('probe failed'));
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, cameraFrameRate });
    await mountCamera();
    if (failure === 'timeout') {
      await act(async () => jest.advanceTimersByTime(999));
      expect(renderer.root.findAllByType(CameraView)).toHaveLength(0);
      await act(async () => jest.advanceTimersByTime(1));
    }
    expect(renderer.root.findByType(CameraView).props).not.toHaveProperty('videoFrameRate');
    act(() => renderer.unmount());
    await mountCamera();
    expect(cameraFrameRate).toHaveBeenCalledTimes(2);
    expect(renderer.root.findByType(CameraView).props.videoFrameRate).toBe(60);
  });

  test('a timeout after unmount cannot overwrite a later successful 60 fps probe', async () => {
    const cameraFrameRate = jest.fn(async () => 60).mockImplementationOnce(() => new Promise(() => {}));
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, cameraFrameRate });
    await mountCamera();
    expect(cameraFrameRate).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
    await mountCamera();
    expect(renderer.root.findByType(CameraView).props.videoFrameRate).toBe(60);
    await act(async () => jest.advanceTimersByTime(1000));
    act(() => renderer.unmount());
    await mountCamera();
    expect(renderer.root.findByType(CameraView).props.videoFrameRate).toBe(60);
    expect(cameraFrameRate).toHaveBeenCalledTimes(2);
  });

  test.each(['NO_DATA first', 'mount error first'])('60 fps retries once without closing or showing an error: %s', async order => {
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, cameraFrameRate: async () => 60 });
    const { onClose } = await mountCamera();
    const toast = jest.spyOn(ToastAndroid, 'show').mockImplementation(() => {});
    const expectSilent = () => {
      expect(onClose).not.toHaveBeenCalled();
      expect(toast).not.toHaveBeenCalled();
      expect(renderer.root.findAllByType(Text).map(node => node.props.children)).not.toContain(t('student.cameraRecorderView.copy008'));
    };
    const lens = () => renderer.root.findByType(CameraView);
    expect(lens().props.videoFrameRate).toBe(60);
    await act(async () => lens().props.onCameraReady());
    await press('Start recording');
    const old = lens().props;
    if (order === 'mount error first') {
      act(() => old.onMountError());
      expectSilent();
      expect(mockStopRecording).not.toHaveBeenCalled();
      expect(lens().props.videoFrameRate).toBe(60);
    }
    await act(async () => {
      mockFailRecording?.(Object.assign(new Error('start'), { code: 'E_RECORDING_NO_DATA' }));
      await Promise.resolve();
      old.onCameraReady();
      if (order === 'NO_DATA first') old.onMountError();
    });
    expectSilent();
    expect(mockStartRate.mock.calls).toEqual([[60]]);
    expect(lens().props).not.toHaveProperty('videoFrameRate');
    mockFinishRecording = undefined;
    await act(async () => {
      lens().props.onCameraReady();
      lens().props.onCameraReady();
    });
    expect(mockFinishRecording).toBeDefined();
    expect(mockStartRate.mock.calls).toEqual([[60], [undefined]]);
    expectSilent();
    await press(t('student.cameraRecorderComponents.copy003'));
    expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
    expectSilent();
  });

  test.each(['file', 'other error'])('a pending 60 fps recording keeps its native %s after a mount error', async result => {
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, cameraFrameRate: async () => 60 });
    const { onClose } = await mountCamera();
    await startRecording();
    act(() => renderer.root.findByType(CameraView).props.onMountError());
    expect(onClose).not.toHaveBeenCalled();
    if (result === 'file') {
      await act(async () => mockFinishRecording?.({ uri }));
      expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
    } else {
      await act(async () => mockFailRecording?.(new Error('interrupted')));
      expect(renderer.root.findByType(CameraView).props.videoFrameRate).toBe(60);
      expect(renderer.root.findAllByType(Text).map(node => node.props.children)).toContain(t('student.cameraRecorderView.copy008'));
    }
    expect(mockStartRate.mock.calls).toEqual([[60]]);
  });

  test.each(['timeout', 'mount error'])('old ready in the same batch as %s cannot enable recording', async reason => {
    jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
      .mockReturnValue({ ...mockMedia, cameraFrameRate: async () => 60 });
    const { onClose } = await mountCamera();
    expect(renderer.root.findByType(CameraView).props.videoFrameRate).toBe(60);
    const old = renderer.root.findByType(CameraView).props;
    act(() => {
      if (reason === 'timeout') jest.advanceTimersByTime(8000);
      else old.onMountError();
      old.onCameraReady();
    });
    const start = renderer.root.findAll(node => node.props.accessibilityLabel === 'Start recording' && node.props.onPress)[0];
    expect(start.props.disabled).toBe(true);
    expect(renderer.root.findByType(CameraView).props).not.toHaveProperty('videoFrameRate');
    expect(onClose).not.toHaveBeenCalled();
    await completeRecording();
  });

  test.each([undefined, 'E_RECORDING_FAILED', 'ERR_VIDEO_RECORDING_FAILED', 'E_RECORDING_INTERRUPTED'])(
    'a recording failure without explicit zero-data evidence (%s) never silently restarts', async code => {
      jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'), 'requireNativeModule')
        .mockReturnValue({ ...mockMedia, cameraFrameRate: async () => 60 });
      await mountCamera();
      await startRecording();
      await act(async () => mockFailRecording?.(Object.assign(new Error(), { code })));
      expect(renderer.root.findByType(CameraView).props.videoFrameRate).toBe(60);
      expect(renderer.root.findAllByType(Text).some(node => node.props.children === t('student.cameraRecorderView.copy008'))).toBe(true);
    });

  test.each(['mount', 'record'] as const)('development %s fault also exercises recovery on a 30-only lens', async fault => {
    const debug = (globalThis as typeof globalThis & { meetpr148: { fault(stage: string): void } }).meetpr148;
    debug.fault(fault);
    const { onClose } = await mountCamera();
    const lens = () => renderer.root.findByType(CameraView);
    const initial = lens();
    expect(initial.props).not.toHaveProperty('videoFrameRate');
    await act(async () => initial.props.onCameraReady());
    if (fault === 'record') await press('Start recording');
    expect(lens()).not.toBe(initial);
    expect(lens().props).not.toHaveProperty('videoFrameRate');
    await act(async () => lens().props.onCameraReady());
    if (fault === 'mount') await press('Start recording');
    await press(t('student.cameraRecorderComponents.copy003'));
    expect(renderer.root.findByType(Video).props.source.uri).toBe(uri);
    expect(onClose).not.toHaveBeenCalled();
  });
});
