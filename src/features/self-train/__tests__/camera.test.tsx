import { expect, jest, test } from '@jest/globals';
import { AppState, Modal, Text } from 'react-native';
import Video from 'react-native-video';
import { CameraView } from 'expo-camera';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ThemeProvider } from '@/design';
import { setLocaleOverride, t } from '@/i18n';
import { saveReplayVideo, saveRecordingVideo } from '../../training/video-upload/gallery-save';
import { deleteLocalVideo } from '../../training/video-upload/native';
import { RestRingIntroduction } from '../../training/rest-timer-session';
import { start } from '../engine';
import { SelfStore } from '../store';
import { SelfContext } from '../context';
import { SelfRoot } from '../views/SelfRoot';
import { demoState } from '../demo';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-video', () => 'Video');
jest.mock('../../training/video-upload/training-video-module', () => ({
  trainingVideoTrim: () => ({ probeGalleryVideo: async () => 'ready' }),
}));
jest.mock('react-native-compressor', () => ({}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: async () => {},
  deactivateKeepAwake: async () => {},
}));
jest.mock('expo-camera', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    Camera: {
      getCameraPermissionsAsync: async () => ({ granted: true }),
      getMicrophonePermissionsAsync: async () => ({ granted: true }),
    },
    CameraView: React.forwardRef(function CameraView(_, ref) {
      React.useImperativeHandle(ref, () => ({
        recordAsync: async () => ({ uri: 'file:///self.mp4' }),
        stopRecording: jest.fn(),
      }));
      return null;
    }),
  };
});
jest.mock('../../training/video-upload/native', () => ({
  deleteLocalVideo: jest.fn(),
  localVideoSize: () => 100,
}));
jest.mock('../../training/video-upload/gallery-save', () => ({
  GallerySaveCancelled: class extends Error {},
  galleryPermission: async () => true,
  saveReplayVideo: jest.fn(async () => undefined),
  saveRecordingVideo: jest.fn(),
}));
jest.mock('@/features/video-player/BadgeCaptureHost', () => ({ useBadgeCapture: () => jest.fn() }));
async function withRecording(run: (context: {
  store: SelfStore;
  tree: ReactTestRenderer;
  tap: (id: string) => Promise<void>;
  record: () => Promise<void>;
}) => Promise<void>, mode?: 'backfill' | 'continue') {
  setLocaleOverride('zh');
  const store = new SelfStore('cam', undefined, undefined, demoState('regular'));
  await store.ready;
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(
        <ThemeProvider>
          <SelfContext.Provider value={store}>
            <SelfRoot />
          </SelfContext.Provider>
        </ThemeProvider>,
      );
    });
    const tap = async (id: string) =>
      await act(async () => {
        await tree.root.findByProps({ testID: id }).props.onPress();
      });
    if (mode) {
      const w = start('logged', ['demo-0', 'demo-1'], Date.now(), [], null, mode === 'backfill' ? '2020-05-01' : undefined);
      w.exercises[0].sets[0].reps = 3;
      Object.assign(w.exercises[1].sets[0], { reps: 8, weight_kg: 75, videoUri: 'content://media/external/video/media/77' });
      await act(async () => {
        await store.replace(w);
        if (mode === 'continue') {
          await store.complete();
          expect(await store.continue(w.id)).toBe(true);
        }
      });
      await tap('return');
    } else await tap('play-demo25');
    await tap('camera-0');
    const record = async () => {
      await act(async () => tree.root.findByType(CameraView).props.onCameraReady());
      await act(async () => {
        tree.root
          .findAll(
            (x) => x.props.accessibilityLabel === t('student.cameraRecorderComponents.copy004') && x.props.onPress,
          )[0]
          .props.onPress();
      });
    };
    await record();
    await run({ store, tree, tap, record });
  } finally {
    await act(async () => tree?.unmount());
    store.stop();
    setLocaleOverride();
  }
}

test.each(['mode', 'account', 'completion'])('gallery save finishing after %s change stays with its own workout', async change => {
  await withRecording(async ({ store, tree, tap }) => {
    const uri = 'content://media/external/video/media/42';
    let finish!: (value: string) => void;
    const pending = new Promise<string>(resolve => { finish = resolve; });
    jest.mocked(saveReplayVideo).mockReturnValueOnce(pending);
    await tap('self.workout.saveVideo');
    const other = new SelfStore('other', undefined, undefined, store.snapshot());
    try {
      await other.ready;
      await act(async () => {
        if (change === 'account') store.stop();
        else await store.choose('coached');
        tree.unmount();
      });
      const id = store.snapshot().active!.id;
      if (change === 'completion') {
        await store.choose('self');
        await store.complete();
        expect(store.snapshot().workouts[id].finished_at).toBeTruthy();
      }
      await act(async () => { finish(uri); await pending; });
      await store.settled();
      expect(other.snapshot().active!.exercises[0].sets[0].videoUri).toBeUndefined();
      const workout = store.snapshot().active ?? store.snapshot().workouts[id];
      expect(workout.exercises[0].sets[0].videoUri).toBe(change === 'account' ? undefined : uri);
    } finally {
      other.stop();
    }
  });
});

test('opening the rest notification keeps an unsaved recording on its preview', async () => {
  await withRecording(async ({ store, tree, tap }) => {
    const deleted = jest.mocked(deleteLocalVideo).mock.calls.length;
    await act(async () => {
      await store.openRest(store.snapshot().active!.id);
      await store.settled();
    });
    expect(deleteLocalVideo).toHaveBeenCalledTimes(deleted);
    jest.mocked(saveReplayVideo).mockResolvedValueOnce('content://media/external/video/media/43');
    await tap('self.workout.saveVideo');
    expect(tree.root.findAllByProps({ testID: 'self.workout.saveVideo' })).toHaveLength(0);
    expect(store.snapshot().active!.exercises[0].sets[0].videoUri).toBe('content://media/external/video/media/43');
  });
});

test('warm-up recording keeps only the last successful gallery URI on its own row', async () => {
  await withRecording(async ({ store, tree, tap, record }) => {
    await tap('self.workout.retake');
    expect(deleteLocalVideo).toHaveBeenCalledWith('file:///self.mp4');
    await record();
    const first = 'content://media/external/video/media/11';
    const second = 'content://media/external/video/media/12';
    const save = jest.mocked(saveReplayVideo);
    save.mockResolvedValueOnce(undefined);
    await tap('self.workout.saveVideo');
    expect(store.snapshot().active!.exercises[0].sets[0]).not.toHaveProperty('videoUri');
    save.mockResolvedValueOnce(first);
    const revision = store.snapshot().active!.revision;
    await tap('self.workout.saveVideo');
    expect(saveReplayVideo).toHaveBeenCalledWith(
      'file:///self.mp4',
      expect.objectContaining({ weightKg: 100, reps: 5 }),
      expect.any(Function),
      expect.any(Function),
    );
    expect(saveRecordingVideo).not.toHaveBeenCalled();
    const rows = () => store.snapshot().active!.exercises[0].sets;
    expect(rows()[0]).toMatchObject({ is_warmup: true, videoUri: first });
    expect(rows()[1]).not.toHaveProperty('videoUri');
    await tap('camera-0');
    expect(tree.root.findByProps({ testID: 'camera-0' }).props.accessibilityLabel).toBe('看视频 · 热身第 1 组');
    expect(tree.root.findByType(Video).props.source.uri).toBe(first);
    expect(tree.root.findAllByType(Text).some(n => [n.props.children].flat().join('') === '1/1')).toBe(false);
    expect(store.recorderClosed()).toBeUndefined();
    await tap('album-retake');
    expect(tree.root.findAllByType(Video)).toHaveLength(0);
    expect(store.recorderClosed()).toBeDefined();
    await act(async () => tree.root.findByType(Modal).props.onRequestClose());
    expect(rows()[0].videoUri).toBe(first);
    await tap('camera-0');
    await tap('album-retake');
    await record();
    save.mockRejectedValueOnce(Error('write failed'));
    await tap('self.workout.saveVideo');
    expect(rows()[0].videoUri).toBe(first);
    save.mockResolvedValueOnce('file:///cache/badged.mp4');
    await tap('self.workout.saveVideo');
    expect(rows()[0].videoUri).toBe(first);
    save.mockResolvedValueOnce(second);
    await tap('self.workout.saveVideo');
    expect(rows()[0].videoUri).toBe(second);
    expect(store.snapshot().active!.revision).toBe(revision);
  });
});

test.each(['backfill', 'continue'] as const)('F06 retakes the displayed set across exercises in %s', async mode => {
  await withRecording(async ({ store, tree, tap, record }) => {
    const save = jest.mocked(saveReplayVideo);
    const first = 'content://media/external/video/media/78';
    save.mockResolvedValueOnce(first);
    await tap('self.workout.saveVideo');
    await tap('camera-0');
    await act(async () => tree.root.findByProps({ accessibilityLabel: '下一个' }).props.onPress());
    expect(tree.root.findByType(Video).props.source.uri).toBe('content://media/external/video/media/77');
    await tap('album-retake');
    await record();
    const replacement = 'content://media/external/video/media/79';
    save.mockResolvedValueOnce(replacement);
    await tap('self.workout.saveVideo');
    expect(save).toHaveBeenLastCalledWith('file:///self.mp4', expect.objectContaining({ weightKg: 75, reps: 8 }),
      expect.any(Function), expect.any(Function));
    const moves = store.snapshot().active!.exercises;
    expect(moves[0].sets[0].videoUri).toBe(first);
    expect(moves[1].sets[0].videoUri).toBe(replacement);
  }, mode);
});

test('F05 playback leaves both clocks running and the rest notification returns to training', async () => {
  const previous = AppState.currentState;
  AppState.currentState = 'active';
  jest.useFakeTimers({ now: new Date('2026-12-27T12:00:00') });
  try {
    await (await RestRingIntroduction.load('cam')).markSettingsShown();
    await withRecording(async ({ store, tree, tap }) => {
      jest.mocked(saveReplayVideo).mockResolvedValueOnce('content://media/external/video/media/44');
      await tap('self.workout.saveVideo');
      await act(async () => { await store.act({ type: 'check', i: 0, j: 1, seconds: 180 }); });
      const w = store.snapshot().active!;
      expect(w.rest?.end).toBe(Date.now() + 180000);
      await tap('camera-0');
      act(() => jest.advanceTimersByTime(5000));
      expect(tree.root.findAllByType(Text).some(n => n.props.children === '0:05')).toBe(true);
      expect(tree.root.findByProps({ testID: 'rest-ring' }).props.accessibilityValue.text).toBe('2:55');
      expect(tree.root.findByType(Video).props.source.uri).toBe('content://media/external/video/media/44');
      await act(async () => { await store.openRest(w.id); await store.settled(); });
      expect(tree.root.findAllByType(Video)).toHaveLength(0);
      expect(tree.root.findByProps({ testID: 'camera-0' })).toBeDefined();
      expect(store.snapshot().active).toMatchObject({ id: w.id, rest: w.rest, pausedAt: null });
    });
  } finally {
    AppState.currentState = previous;
    jest.useRealTimers();
  }
});
