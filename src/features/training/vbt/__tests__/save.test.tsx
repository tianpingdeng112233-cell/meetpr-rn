import { expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SpeedBadge, SpeedGraphics } from '../SpeedOverlay';
import { Switch, Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { SpeedReplay } from '../SpeedReplay';
import type { Measurement } from '../storage';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-video', () => 'Video');
jest.mock('react-native-compressor', () => ({}));
const mockSave = jest.fn(async (..._args: unknown[]) => {});
jest.mock('../../video-upload/gallery-save', () => ({
  saveSelectedVideo: (...args: unknown[]) => mockSave(...args), saveReplayVideo: (...args: unknown[]) => mockSave(...args), GallerySaveCancelled: class extends Error {},
}));

const measurement: Measurement = { startSeconds: 1, endSeconds: 3, circle: { radius: .15, time: 1, x: .4, y: .5 },
  lift: 'squat', exerciseId: 'squat', ordinal: 1, diameterM: .45, weightKg: 100, reps: 5, measuredAt: 1,
  result: { reps: [], frames: [], reason: null, engineVersion: '1', metricVersion: '1' } };

test.each([true, false])('measured replay saves on one tap and confirms only on success (editor=%s)', async editor => {
  let tree!: ReactTestRenderer;
  const uri = editor ? 'file:///original' : 'https://video.test/prepared.mp4';
  let finish!: () => void;
  mockSave.mockClear().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  await act(async () => {
    tree = create(<SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: 0 }}>
      <SpeedReplay editor={editor} uri={uri} measurement={measurement}
        badge={{ exerciseName: 'Squat', reps: 5, rpe: 8 }} refreshURL={async () => ''} onClose={() => {}} />
    </SafeAreaInsetsContext.Provider>);
  });
  const button = (label: string) => tree.root.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === label);
  try {
    await act(async () => { button(t('vbt.save'))!.props.onPress(); });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave.mock.calls[0][0]).toEqual(editor ? { uri, startSeconds: 1, endSeconds: 3 } : uri);
    expect(mockSave.mock.calls[0][1]).toMatchObject({ reps: null, rpe: 8 });
    expect(tree.root.findAllByType(Switch)).toHaveLength(0);
    expect(button(t('chat.videoExport.exporting'))?.props.disabled).toBe(true);
    expect(button(t('vbt.saved'))).toBeUndefined();
    await act(async () => { finish(); });
    expect(button(t('vbt.saved'))?.props.disabled).toBe(true);
  } finally { act(() => tree.unmount()); }
});

test('the measured badge pairs the exercise with the latest rep, then the load with its speed', () => {
  let tree!: ReactTestRenderer;
  const result = { ...measurement.result, reps: [
    { start: 0, bottom: .3, top: 1, end: 1.2, meanSpeed: .57, travelCm: 43, reason: null },
    { start: 2, bottom: 2.3, top: 3, end: 3.2, meanSpeed: .49, travelCm: 43, reason: null },
  ] };
  const card = (time: number, rpe: number | null = 8) => <SpeedBadge width={226} time={time} result={result}
    badge={{ exerciseName: 'Squat', setOrdinal: 2, weightKg: 100, reps: 5, rpe }} />;
  const texts = () => tree.root.findAllByType(Text).map(n => n.props.children);
  act(() => { tree = create(card(.9)); });
  try {
    expect(texts()).toEqual(['Set 2', 'Squat', '100 kg · RPE 8']);
    act(() => tree.update(card(1)));
    expect(texts()).toEqual(['Set 2', 'Squat', t('vbt.rep', [1]), '100 kg · RPE 8', '0.57', 'm/s']);
    act(() => tree.update(card(3, null)));
    expect(texts()).toEqual(['Set 2', 'Squat', t('vbt.rep', [2]), '100 kg', '0.49', 'm/s']);
  } finally { act(() => tree.unmount()); }
});

test('progress reuses the trace for the speed chart without rescanning the entire recording', () => {
  let reads = 0;
  const frames = new Proxy([
    { time: 0, x: .5, y: .5, valid: true, velocity: 0 },
    { time: .5, x: .5, y: .3, valid: true, velocity: .52 },
    { time: 10, x: .5, y: .4, valid: true, velocity: .81 },
  ], { get(target, key, receiver) {
    if (key === '2') reads++;
    return Reflect.get(target, key, receiver);
  } });
  const result = { ...measurement.result, frames, reps: [
    { start: 0, bottom: .3, top: 1, end: 1.2, meanSpeed: .57, travelCm: 43, reason: null },
  ] };
  const graphics = (time: number) => <SpeedGraphics time={time} result={result} top={10} bottom={10} aspect={.5} />;
  let tree!: ReactTestRenderer;
  act(() => { tree = create(graphics(.2)); });
  try {
    act(() => tree.root.findAllByType(View)[0].props.onLayout!({ nativeEvent: { layout: { width: 360, height: 640 } } } as never));
    reads = 0;
    act(() => tree.update(graphics(.6)));
    expect(tree.root.findAllByType(Text).map(n => n.props.children)).toContain('0.52');
    expect(reads).toBe(0);
  } finally { act(() => tree.unmount()); }
});
