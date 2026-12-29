import { expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SpeedBadge } from '../SpeedOverlay';
import { Switch, Text } from 'react-native';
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
  let finish!: () => void;
  mockSave.mockClear().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  await act(async () => {
    tree = create(<SafeAreaInsetsContext.Provider value={{ top: 0, left: 0, right: 0, bottom: 0 }}>
      <SpeedReplay editor={editor} uri="file:///original" measurement={measurement}
        badge={{ exerciseName: 'Squat', reps: 5, rpe: 8 }} refreshURL={async () => ''} onClose={() => {}} />
    </SafeAreaInsetsContext.Provider>);
  });
  const button = (label: string) => tree.root.findAllByType(FeedbackPressable).find(node => node.props.accessibilityLabel === label);
  try {
    await act(async () => { button(t('vbt.save'))!.props.onPress(); });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave.mock.calls[0][0]).toEqual(editor ? { uri: 'file:///original', startSeconds: 1, endSeconds: 3 } : 'file:///original');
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
