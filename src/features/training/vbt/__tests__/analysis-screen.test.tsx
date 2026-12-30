import { expect, jest, test } from '@jest/globals';
import { Animated, StyleSheet, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import Video from 'react-native-video';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { PlateSelector } from '../PlateSelector';
import { sampleEngine } from '../sample-engine';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
const mockSeek = jest.fn<(seconds: number, tolerance: number) => void>();
jest.mock('react-native-video', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return React.forwardRef(function MockVideo(_props, ref) {
    React.useImperativeHandle(ref, () => ({ seek: mockSeek }));
    return null;
  });
});

test('waits for the original frame, then cancellation keeps the chosen diameter for the next analysis', async () => {
  let resume!: () => void;
  const firstStep = new Promise<void>(resolve => { resume = resolve; });
  const engine = sampleEngine('normal', () => firstStep);
  const measured = jest.fn();
  let tree!: ReactTestRenderer;
  const button = (label: string) => tree.root.findAllByType(FeedbackPressable).find(n => n.props.accessibilityLabel === label)!;
  const press = (label: string) => act(async () => { button(label).props.onPress(); });
  await act(async () => {
    tree = create(<PlateSelector engine={engine} clip={{ uri: 'file:///original', startSeconds: 2, endSeconds: 27 }}
      target={{ studentId: 'one', stableSetId: 'two', exerciseId: 'three', lift: 'squat', ordinal: 1 }}
      badge={{ reps: 3, weightKg: 100 }} dismiss={() => {}} measured={measured} />);
  });
  try {
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    mockSeek.mockClear();
    act(() => {
      const player = tree.root.findByType(Video);
      player.props.onLoad?.({ naturalSize: { width: 360, height: 640 } } as never);
      player.props.onReadyForDisplay?.();
    });
    expect(mockSeek).toHaveBeenCalledWith(3, 0);
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    const video = () => tree.root.findByType(Video).props;
    const seekDone = (index = -1) => {
      const seekTime = Math.round(mockSeek.mock.calls.at(index)![0] * 1000) / 1000;
      act(() => video().onSeek?.({ seekTime, currentTime: seekTime }));
    };
    seekDone();
    expect(button(t('vbt.measure')).props.disabled).toBe(false);
    const slider = () => tree.root.findByProps({ accessibilityRole: 'adjustable' });
    const advance = () => act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    advance();
    act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    seekDone();
    expect(button(t('vbt.measure')).props.disabled).toBe(false);
    advance();
    advance();
    seekDone(-2);
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    await press(t('vbt.measure'));
    expect(button(t('chat.cancel'))).toBeUndefined();
    seekDone();
    expect(button(t('vbt.measure')).props.disabled).toBe(false);
    await press(t('vbt.custom'));
    await press(t('vbt.larger'));
    await press(t('vbt.measure'));
    await press(t('chat.cancel'));
    await act(async () => { resume(); });
    expect(measured).not.toHaveBeenCalled();
    expect(button(t('vbt.measure')).props.disabled).toBe(false);
    await press(t('vbt.measure'));
    expect(measured).toHaveBeenCalledWith(expect.objectContaining({ diameterM: .36, reps: 3, weightKg: 100 }));
  } finally {
    await act(async () => tree.unmount());
  }
});

test('repeated drags reach a plate far from the suggested circle', async () => {
  jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: (done?: (r: { finished: boolean }) => void) => done?.({ finished: true }), stop: () => {}, reset: () => {} }) as never);
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<PlateSelector engine={sampleEngine('normal', async () => {})} clip={{ uri: 'file:///original', startSeconds: 2, endSeconds: 27 }}
      target={{ studentId: 'one', stableSetId: 'two', exerciseId: 'three', lift: 'squat', ordinal: 1 }}
      badge={{ reps: 3 }} dismiss={() => {}} measured={() => {}} />);
  });
  const ring = () => tree.root.findAllByType(View).find(node => node.props.onResponderRelease && StyleSheet.flatten(node.props.style)?.left !== undefined)!;
  const touch = (x: number) => ({ nativeEvent: { pageX: x, pageY: x } });
  const centre = () => { const s = StyleSheet.flatten(ring().props.style); return [Number(s.left) + Number(s.width) / 2, Number(s.top) + Number(s.height) / 2]; };
  try {
    await act(async () => { tree.root.findAllByType(View).find(node => StyleSheet.flatten(node.props.style)?.overflow === 'hidden')!
      .props.onLayout({ nativeEvent: { layout: { width: 360, height: 480 } } }); });
    await act(async () => { tree.root.findByType(Video).props.onReadyForDisplay?.(); });
    for (let i = 0; i < 4; i++) {
      act(() => ring().props.onResponderGrant(touch(0)));
      act(() => ring().props.onResponderMove(touch(400)));
      act(() => ring().props.onResponderRelease(touch(400)));
    }
    // The frame is 270 by 480. The plate at (0.75, 0.65) is inside the reachable area.
    expect(centre()[0]).toBeGreaterThan(.75 * 270);
    expect(centre()[1]).toBeGreaterThan(.65 * 480);
  } finally {
    await act(async () => tree.unmount());
    jest.restoreAllMocks();
  }
});

test.each([2.01, 3, 4])('suggestion and scrubbing stay on a displayable frame before %s seconds', async endSeconds => {
  let tree!: ReactTestRenderer;
  mockSeek.mockClear();
  await act(async () => {
    tree = create(<PlateSelector engine={sampleEngine()} clip={{ uri: 'file:///original', startSeconds: 2, endSeconds }}
      target={{ studentId: 'one', stableSetId: 'two', exerciseId: 'three', lift: 'squat', ordinal: 1 }}
      badge={{ reps: 3 }} dismiss={() => {}} measured={() => {}} />);
  });
  try {
    const player = tree.root.findByType(Video);
    act(() => {
      player.props.onLoad?.({ naturalSize: { width: 360, height: 640 } } as never);
      player.props.onReadyForDisplay?.();
    });
    expect(mockSeek.mock.calls[0][0]).toBeLessThan(endSeconds);
    const slider = tree.root.findByProps({ accessibilityRole: 'adjustable' });
    act(() => slider.props.onLayout({ nativeEvent: { layout: { width: 100 } } }));
    act(() => slider.props.onResponderGrant({ nativeEvent: { locationX: 100 } }));
    const seekTime = mockSeek.mock.calls.at(-1)![0];
    expect(seekTime).toBeCloseTo(endSeconds === 2.01 ? 2 : endSeconds - 1 / 30, 5);
    expect(slider.props.accessibilityValue.max).toBe(seekTime);
    act(() => player.props.onSeek?.({ seekTime, currentTime: seekTime }));
    expect(tree.root.findAllByType(FeedbackPressable).find(n => n.props.accessibilityLabel === t('vbt.measure'))!.props.disabled).toBe(false);
  } finally { act(() => tree.unmount()); }
});
