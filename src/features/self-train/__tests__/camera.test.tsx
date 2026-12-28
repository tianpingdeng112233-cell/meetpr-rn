import { expect, jest, test } from '@jest/globals';
import { CameraView } from 'expo-camera';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ThemeProvider } from '@/design';
import { setLocaleOverride, t } from '@/i18n';
import { saveReplayVideo, saveRecordingVideo } from '../../training/video-upload/gallery-save';
import { deleteLocalVideo } from '../../training/video-upload/native';
import { SelfStore } from '../store';
import { SelfContext } from '../context';
import { SelfRoot } from '../views/SelfRoot';
import { demoState } from '../demo';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-video', () => 'Video');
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
}) => Promise<void>) {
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
    await tap('play-demo25');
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
  await withRecording(async ({ store, tap, record }) => {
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
