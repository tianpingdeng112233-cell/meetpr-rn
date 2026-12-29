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
jest.mock('react-native-video', () => 'Video');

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
    await act(async () => { tree.root.findByType(Video).props.onReadyForDisplay?.(); });
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    const video = () => tree.root.findByType(Video).props;
    const seekDone = (seekTime: number) => act(() => video().onSeek?.({ seekTime, currentTime: seekTime }));
    seekDone(3);
    expect(button(t('vbt.measure')).props.disabled).toBe(false);
    const slider = () => tree.root.findByProps({ accessibilityRole: 'adjustable' });
    const advance = () => act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    advance();
    act(() => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    seekDone(3);
    expect(button(t('vbt.measure')).props.disabled).toBe(false);
    advance();
    advance();
    seekDone(3.033);
    expect(button(t('vbt.measure')).props.disabled).toBe(true);
    await press(t('vbt.measure'));
    expect(button(t('chat.cancel'))).toBeUndefined();
    seekDone(3.067);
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

test('delivery during analysis sends the result to the current attachment', async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  const engine = sampleEngine('normal', () => pending);
  const beforeDelivery = jest.fn();
  const afterDelivery = jest.fn();
  const screen = (measured: () => void) => <PlateSelector engine={engine}
    clip={{ uri: 'file:///original', startSeconds: 2, endSeconds: 27 }}
    target={{ studentId: 'one', stableSetId: 'two', exerciseId: 'three', lift: 'squat', ordinal: 1 }}
    badge={{ reps: 3 }} dismiss={() => {}} measured={measured} />;
  let tree!: ReactTestRenderer;
  await act(async () => { tree = create(screen(beforeDelivery)); });
  try {
    const video = tree.root.findByType(Video);
    act(() => {
      video.props.onReadyForDisplay?.();
      video.props.onSeek?.({ seekTime: 3, currentTime: 3 });
    });
    act(() => tree.root.findAllByType(FeedbackPressable).find(n => n.props.accessibilityLabel === t('vbt.measure'))!.props.onPress());
    act(() => tree.update(screen(afterDelivery)));
    await act(async () => { finish(); });
    expect(beforeDelivery).not.toHaveBeenCalled();
    expect(afterDelivery).toHaveBeenCalledTimes(1);
  } finally { await act(async () => tree.unmount()); }
});
