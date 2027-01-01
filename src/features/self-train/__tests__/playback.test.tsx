import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AppState, Dimensions, Modal, StyleSheet, Text, View } from 'react-native';
import Video from 'react-native-video';
import { ColorSchemeProvider } from '@/design/theme';
import { setLocaleOverride, t } from '@/i18n';
import { SelfStore } from '../store';
import { SelfContext } from '../context';
import { demoState } from '../demo';
import { SelfRoot } from '../views/SelfRoot';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-compressor', () => ({}));
const mockSeek = jest.fn();
jest.mock('react-native-video', () => ({
  __esModule: true,
  default: function MockVideo({ ref }: { ref: import('react').Ref<unknown> }) {
    const React = jest.requireActual<typeof import('react')>('react');
    React.useImperativeHandle(ref, () => ({ seek: mockSeek }));
    return null;
  },
}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
const mockProbe = jest.fn(async (_uri: string): Promise<string> => 'ready');
jest.mock('../../training/video-upload/training-video-module', () => ({
  trainingVideoTrim: () => ({ probeGalleryVideo: mockProbe }),
}));

const warm = 'content://media/external/video/media/11';
const squat = 'content://media/external/video/media/12';
const press = 'content://media/external/video/media/13';
let store: SelfStore, tree: ReactTestRenderer;
const tap = async (testID: string) => {
  await act(async () => {
    await tree.root.findByProps({ testID }).props.onPress();
  });
};
const button = (accessibilityLabel: string) =>
  tree.root.findAll((n) => n.props.accessibilityLabel === accessibilityLabel && n.props.onPress)[0];
const text = (value: string) =>
  tree.root.findAllByType(Text).some((n) => [n.props.children].flat().join('') === value);
const decoder = () => tree.root.findByType(Video).props;

// The demo workout is six days old and History opens on the current month, so pin a day
// late in the month. Only Date is faked. Timers stay real.
beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-28T12:00:00'),
    doNotFake: [
      'hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval',
      'clearInterval', 'setTimeout', 'clearTimeout',
    ],
  });
});

async function history(locale: 'zh' | 'en' | 'zh-Hant' = 'zh') {
  setLocaleOverride(locale);
  const seed = demoState('regular');
  seed.calendar = 'list';
  const workout = seed.workouts.demo21;
  const [first, second] = workout.exercises;
  first.sets[0].videoUri = warm;
  first.sets[3].videoUri = squat;
  second.sets[0].videoUri = press;
  seed.workouts.demo23.workout_date = workout.workout_date;
  seed.workouts.demo23.exercises[0].sets[1].videoUri = 'content://media/external/video/media/14';
  store = new SelfStore('album', undefined, undefined, seed);
  await store.ready;
  await act(async () => {
    tree = create(
      <ColorSchemeProvider scheme={locale === 'zh' ? 'light' : 'dark'}>
        <SelfContext.Provider value={store}>
          <SelfRoot />
        </SelfContext.Provider>
      </ColorSchemeProvider>,
    );
  });
  await tap('tab-history');
  await tap('day-' + workout.workout_date);
}
afterEach(async () => {
  await act(async () => tree?.unmount());
  store?.stop();
  mockProbe.mockClear();
  setLocaleOverride();
  jest.useRealTimers();
});

test('F04 list and F01 detail open the selected album video, including warm-ups only in detail', async () => {
  await history();
  expect(button('看视频 · 热身第 1 组')).toBeUndefined();
  expect(button('看视频 · 第 2 组').props.accessibilityValue?.text).toBe('140 kg × 5 · RPE 8');
  await act(async () => button('看视频 · 第 2 组').props.onPress());
  expect(mockProbe).toHaveBeenCalledWith(squat);
  expect(decoder().source.uri).toBe(squat);
  expect(text('第 2 组 · RPE 8')).toBe(true);
  expect(text('2/3')).toBe(true);
  expect(text('重拍')).toBe(false);
  await act(async () => tree.root.findByType(Modal).props.onRequestClose());
  await tap('history-title-demo21');
  await act(async () => button('看视频 · 热身第 1 组').props.onPress());
  expect(decoder().source.uri).toBe(warm);
  expect(text('热身组')).toBe(true);
  expect(text('1/3')).toBe(true);
  await act(async () => button(t('chat.closePlayback')).props.onPress());
  expect(tree.root.findAllByType(Video)).toHaveLength(0);
});

test('F03 only a confirmed deletion hides controls, read and decode failures offer retry', async () => {
  await history();
  mockProbe
    .mockRejectedValueOnce(new Error('provider busy'))
    .mockResolvedValueOnce('ready')
    .mockResolvedValueOnce('gone');
  await act(async () => button('看视频 · 第 2 组').props.onPress());
  expect(text('相册里没有这条视频了')).toBe(false);
  expect(tree.root.findAllByType(Video)).toHaveLength(0);
  await act(async () => button('重试').props.onPress());
  expect(decoder().source.uri).toBe(squat);
  await act(async () => decoder().onError());
  expect(text('相册里没有这条视频了')).toBe(false);
  await act(async () => button('重试').props.onPress());
  expect(text('相册里没有这条视频了')).toBe(true);
  expect(tree.root.findAllByType(Video)).toHaveLength(0);
  expect(tree.root.findAllByProps({ accessibilityRole: 'adjustable' })).toHaveLength(0);
  expect(button(t('chat.playVideo'))).toBeUndefined();
  expect(button(t('training.previewPause'))).toBeUndefined();
  expect(store.snapshot().workouts.demo21.exercises[0].sets[3].videoUri).toBe(squat);
});

function swipe(dx: number, dy = 0) {
  const stage = tree.root.findByProps({ testID: 'album-stage' });
  act(() => {
    stage.props.onResponderGrant({ nativeEvent: { pageX: 150, pageY: 200 } });
    stage.props.onResponderRelease({ nativeEvent: { pageX: 150 + dx, pageY: 200 + dy } });
  });
}

test('F02 swipes and arrows skip empty sets, cross exercises, stop at the edges and autoplay', async () => {
  await history();
  mockProbe.mockResolvedValueOnce('gone');
  await act(async () => button('看视频 · 第 2 组').props.onPress());
  expect(text('相册里没有这条视频了')).toBe(true);
  await act(async () => button('下一个').props.onPress());
  expect(decoder().source.uri).toBe(press);
  act(() => decoder().onLoad({ duration: 9 }));
  expect(decoder().paused).toBe(false);
  expect(text('第 1 组 · RPE 8')).toBe(true);
  // On a device the native player takes every touch unless its layer opts out.
  expect(tree.root.findAll(n => n.props.pointerEvents === 'none' && n.findAllByType(Video).length > 0).length).toBeGreaterThan(0);
  expect(button('下一个')).toBeUndefined();
  swipe(-90);
  swipe(49);
  swipe(60, 110);
  expect(text('3/3')).toBe(true);
  await act(async () => swipe(80));
  expect(decoder().source.uri).toBe(squat);
  await act(async () => button('上一个').props.onPress());
  expect(button('上一个')).toBeUndefined();
  expect(decoder().source.uri).toBe(warm);
  await act(async () => swipe(-60));
  expect(decoder().source.uri).toBe(squat);
});

test('switching while the album is loading discards the previous probe', async () => {
  await history();
  let finish!: (value: string) => void;
  mockProbe.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await act(async () => button('看视频 · 第 2 组').props.onPress());
  expect(tree.root.findAllByType(Video)).toHaveLength(0);
  await act(async () => button('下一个').props.onPress());
  await act(async () => finish('gone'));
  expect(text('相册里没有这条视频了')).toBe(false);
  expect(decoder().source.uri).toBe(press);
});

test('F02 plays with sound, scrubs, stops at the end, replays and stays paused on return', async () => {
  await history();
  const mocked = jest.isMockFunction(AppState.addEventListener);
  const listeners = jest.spyOn(AppState, 'addEventListener');
  try {
    const offset = listeners.mock.calls.length;
    await act(async () => button('看视频 · 第 2 组').props.onPress());
    act(() => decoder().onLoad({ duration: 12 }));
    expect(decoder().paused).toBe(false);
    expect(decoder().muted).not.toBe(true);
    expect(tree.root.findAllByProps({ testID: 'set-video-badge-layer' })).toHaveLength(0);
    const bar = tree.root.findByProps({ accessibilityRole: 'adjustable' });
    act(() => {
      bar.props.onLayout({ nativeEvent: { layout: { width: 200 } } });
      bar.props.onResponderGrant({ nativeEvent: { locationX: 50 } });
    });
    expect(decoder().paused).toBe(true);
    act(() => bar.props.onResponderRelease({ nativeEvent: { locationX: 100 } }));
    expect(mockSeek).toHaveBeenLastCalledWith(6);
    act(() => decoder().onSeek({ seekTime: 6 }));
    expect(decoder().paused).toBe(false);
    expect(text('0:06')).toBe(true);
    act(() => decoder().onEnd());
    expect(text('0:12')).toBe(true);
    expect(decoder().paused).toBe(true);
    act(() => button(t('chat.playVideo')).props.onPress());
    expect(mockSeek).toHaveBeenLastCalledWith(0);
    act(() => decoder().onSeek({ seekTime: 0 }));
    expect(decoder().paused).toBe(false);
    const change = listeners.mock.calls.slice(offset).find(([type]) => type === 'change')![1] as (
      s: string,
    ) => void;
    act(() => change('background'));
    act(() => change('active'));
    expect(decoder().paused).toBe(true);
  } finally {
    if (!mocked) listeners.mockRestore();
  }
});

test.each(['en', 'zh-Hant'] as const)(
  'F01 dark %s at 2× keeps a 44-wide slot on every 44-high row',
  async (locale) => {
    const dimensions = jest
      .spyOn(Dimensions, 'get')
      .mockReturnValue({ width: 360, height: 740, fontScale: 2, scale: 3 });
    try {
      await history(locale);
      await tap('history-title-demo21');
      const rows = tree.root.findAllByType(View).filter((node) => {
        const style = StyleSheet.flatten(node.props.style);
        return (
          style?.height === 44 &&
          style.flexDirection === 'row' &&
          node.findAllByType(Text).some((n) => [n.props.children].flat().join('').includes(' kg × '))
        );
      });
      expect(rows).toHaveLength(19);
      for (const row of rows) {
        const slot = row.findAllByType(View).find((n) => StyleSheet.flatten(n.props.style)?.width === 44);
        expect(slot).toBeDefined();
      }
      mockProbe.mockResolvedValueOnce('retry');
      const name = locale === 'en' ? 'Watch video · Set 2' : '看影片 · 第 2 組';
      await act(async () => button(name).props.onPress());
      expect(button(t('student.videoAttachmentSection.copy002'))).toBeDefined();
      expect(text(t('self.video.gone'))).toBe(false);
      expect(tree.root.findAllByType(Modal).at(-1)?.props.animationType).toBe('none');
    } finally {
      dimensions.mockRestore();
    }
  },
);
