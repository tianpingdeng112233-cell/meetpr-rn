import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';
import { Toast } from '@/design/Toast';
import { day, plan } from '@/domain/plan/test-fixtures';
import { trainingWeekStrip } from '@/domain/plan/week-strip';
import { setLocaleOverride } from '@/i18n';
import { TrainingWeekStrip } from '../TrainingWeekStrip';

jest.mock('react-native-safe-area-context', () =>
  (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: unknown }).default);
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

let renderer: ReactTestRenderer;
beforeEach(() => setLocaleOverride('en'));
afterEach(() => { act(() => renderer?.unmount()); setLocaleOverride(null); });
const copy = () => renderer.root.findAllByType(Text).map(node => [node.props.children].flat().join(''));

test('all seven cells show date numbers while retaining day selection and rest accessibility', () => {
  const fixture = plan([
    day('done', { completed_at: '2026-09-07T12:00:00Z' }),
    day('behind', { day_of_week: 2 }),
    day('today', { day_of_week: 3 }),
    day('future', { day_of_week: 4 }),
  ]);
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, null, '2026-09-09')} onSelect={jest.fn()} />); });
  expect(copy().filter(text => /^D\d+$/.test(text))).toEqual([]);
  expect(copy()).toEqual(expect.arrayContaining(['7', '8', '9', '10', '11', '12', '13']));
  expect(copy()).not.toEqual(expect.arrayContaining(['9/8']));
  for (const restDate of ['9/11', '9/12', '9/13']) expect(copy()).not.toContain(restDate);
  for (const label of ['W1D1, Mon 9/7', 'W1D2, Tue, behind schedule', 'W1D3, Wed 9/9', 'Fri, rest day']) {
    expect(renderer.root.findAllByProps({ accessibilityLabel: label }).length).toBeGreaterThan(0);
  }
});

test('the compact strip contains only calendar cells and fixed navigation, without week heading or dots', () => {
  const fixture = plan([day('first'), day('last', { week_number: 2 })]);
  const select = jest.fn();
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, null, '2026-09-07')} onSelect={select} />); });
  expect(copy()).not.toContain('W1');
  expect(copy()).not.toContain('Current week');
  expect(renderer.root.findAllByProps({ importantForAccessibility: 'no-hide-descendants' })).toHaveLength(0);
  const previous = () => renderer.root.findAllByProps({ accessibilityLabel: 'Previous week' })[0];
  const next = () => renderer.root.findAllByProps({ accessibilityLabel: 'Next week' })[0];
  expect(previous().props.accessibilityState.disabled).toBe(true);
  expect(next().props.accessibilityState.disabled).toBe(false);
  act(() => next().props.onPress());
  expect(select).toHaveBeenLastCalledWith('last');
  act(() => { renderer.update(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, 'last', '2026-09-07')} onSelect={select} />); });
  expect(previous().props.accessibilityState.disabled).toBe(false);
  expect(next().props.accessibilityState.disabled).toBe(true);
  act(() => previous().props.onPress());
  expect(select).toHaveBeenLastCalledWith('first');
});

test('week arrows sit in the row with a 44dp-wide target instead of floating in the page gutter', () => {
  const fixture = plan([day('first'), day('last', { week_number: 2 })]);
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, null, '2026-09-07')} onSelect={jest.fn()} />); });
  for (const label of ['Previous week', 'Next week']) {
    const arrow = StyleSheet.flatten(renderer.root.findAllByProps({ accessibilityLabel: label })[0].props.style);
    expect(arrow.width).toBeGreaterThanOrEqual(44);
    expect(arrow.minHeight).toBeGreaterThanOrEqual(64);
    expect(arrow.position).not.toBe('absolute');
    expect(arrow.left ?? 0).toBeGreaterThanOrEqual(0);
    expect(arrow.right ?? 0).toBeGreaterThanOrEqual(0);
  }
});

test('date circles shrink to fit a 360dp screen and the selection ring takes no layout width', () => {
  const fixture = plan([day('first'), day('second', { day_of_week: 2 })]);
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, 'first', '2026-09-07')} onSelect={jest.fn()} />); });
  const layout = (width: number) => act(() => renderer.root.findAll(node => typeof node.type === 'string' && typeof node.props.onLayout === 'function')[0]
    .props.onLayout({ nativeEvent: { layout: { width } } }));
  const circle = () => StyleSheet.flatten(renderer.root.findAllByProps({ testID: 'week-day-circle-first' })[0].props.style);
  layout(360 - 88);
  expect(circle().width).toBe(32);
  expect(circle().height).toBe(32);
  layout(393 - 88);
  expect(circle().width).toBe(36);
  const rings = renderer.root.findAll(node => typeof node.type === 'string' && node.props.testID === 'week-day-ring');
  expect(rings).toHaveLength(1);
  expect(StyleSheet.flatten(rings[0].props.style).position).toBe('absolute');
});

test('rest and training dates reserve the same circle height on narrow and wide calendar pages', () => {
  const fixture = plan([
    day('first'), day('second', { week_number: 2 }),
    day('last', { week_number: 2, day_of_week: 7, shifted_to_date: '2026-09-22' }),
  ]);
  const renderWeek = (id: string) => <TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, id)} onSelect={jest.fn()} />;
  act(() => { renderer = create(renderWeek('first')); });
  for (const [id, restDate, width] of [['first', 8, 272], ['second', 15, 305]] as const) {
    act(() => renderer.update(renderWeek(id)));
    act(() => renderer.root.findByProps({ testID: 'week-calendar' }).props.onLayout({ nativeEvent: { layout: { width, height: 70 } } }));
    const circle = renderer.root.findByProps({ testID: 'week-day-circle-' + id });
    const rest = renderer.root.findAllByType(Text).find(node => node.props.children === restDate)!;
    const height = StyleSheet.flatten(circle.parent!.props.style).height;
    expect(height).toBe(StyleSheet.flatten(circle.props.style).height + 8);
    expect(StyleSheet.flatten(rest.parent!.props.style).height).toBe(height);
  }
});

function adjustableStrip() {
  const fixture = plan([
    day('done', { completed_at: '2026-09-07T12:00:00Z' }), day('lift', { day_of_week: 3 }),
    day('next', { week_number: 2 }),
  ], { date_window: { from: '2026-09-09', to: '2026-09-14' } });
  const select = jest.fn(), move = jest.fn();
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, null, '2026-09-08')}
    onSelect={select} onMove={move} />); });
  act(() => renderer.root.findAllByProps({ testID: 'week-calendar' })[0].props.onLayout({ nativeEvent: { layout: { width: 292, height: 70 } } }));
  const touch = (date: string, dx: number, dy = 0) => {
    const cell = () => renderer.root.findAllByProps({ testID: 'week-cell-' + date })[0].props;
    const event = (x: number, y: number, timestamp: number) => ({ nativeEvent: { pageX: 140 + x, pageY: 230 + y, locationX: 20 + x, locationY: 46 + y, timestamp } });
    act(() => cell().onResponderGrant(event(0, 0, 0)));
    act(() => cell().onResponderMove(event(dx, dy, 28)));
    act(() => cell().onResponderRelease(event(dx, dy, 55)));
  };
  return { select, move, touch };
}

test('a 28ms move from an unfinished date drags, even beyond swipe distance, and never changes weeks', () => {
  const { select, move, touch } = adjustableStrip();
  touch('2026-09-09', 47);
  expect(move).toHaveBeenCalledWith('lift', '2026-09-10');
  expect(select).not.toHaveBeenCalled();
});

test('a tap and up to six points of jitter still select the same training day', () => {
  const { select, move, touch } = adjustableStrip();
  touch('2026-09-09', 6);
  expect(select).toHaveBeenCalledWith('lift');
  expect(move).not.toHaveBeenCalled();
});

test.each(['2026-09-07', '2026-09-08'])('a horizontal swipe starting on a completed or blank date %s changes weeks', date => {
  const { select, move, touch } = adjustableStrip();
  touch(date, -55);
  expect(select).toHaveBeenCalledWith('next');
  expect(move).not.toHaveBeenCalled();
});

test('accessible moves list only permitted destinations and follow the same drop path', () => {
  const { move } = adjustableStrip();
  const cell = renderer.root.findAllByProps({ testID: 'week-cell-2026-09-09' })[0];
  expect(cell.props.accessibilityActions).toContainEqual({ name: '2026-09-10', label: 'Move to Thu 9/10' });
  expect(cell.props.accessibilityActions).toHaveLength(5);
  act(() => cell.props.onAccessibilityAction({ nativeEvent: { actionName: '2026-09-10' } }));
  expect(move).toHaveBeenCalledWith('lift', '2026-09-10');
});

test.each([520, -80])('a slow drag highlights and drops on Thursday at pageY %i', y => {
  const { track, release, move, select } = edgeDrag();
  track(190, y);
  expect(renderer.root.findByProps({ testID: 'week-over-2026-09-10' })).toBeTruthy();
  release(190, y, 400);
  expect(select).not.toHaveBeenCalled();
  expect(move).toHaveBeenCalledWith('tue', '2026-09-10');
});

test('the original responder keeps dragging Sunday after a 450ms arrow turn and drops on Monday', () => {
  jest.useFakeTimers();
  try {
    const fixture = plan([day('first'), day('sun', { day_of_week: 7 }), day('wed', { week_number: 2, day_of_week: 3 })],
      { date_window: { from: '2026-09-07', to: null } });
    const move = jest.fn(), select = jest.fn(), lock = jest.fn();
    act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture)}
      onSelect={select} onMove={move} onLock={lock} />); });
    act(() => renderer.root.findByProps({ testID: 'week-calendar' }).props.onLayout({ nativeEvent: { layout: { width: 292, height: 70 } } }));
    const source = renderer.root.findByProps({ testID: 'week-cell-2026-09-13' });
    const event = (pageX: number) => ({ nativeEvent: { pageX, pageY: 220, timestamp: Date.now(), locationX: 20, locationY: 46 } });
    act(() => source.props.onResponderGrant(event(316)));
    act(() => source.props.onResponderMove(event(360)));
    act(() => { jest.advanceTimersByTime(449); });
    expect(copy()).not.toContain('14');
    act(() => { jest.advanceTimersByTime(1); });
    expect(copy()).toContain('14');
    expect(lock).toHaveBeenLastCalledWith(true);
    expect(select).not.toHaveBeenCalled();
    act(() => source.props.onResponderMove(event(64)));
    expect(renderer.root.findByProps({ testID: 'week-over-2026-09-14' })).toBeTruthy();
    act(() => source.props.onResponderRelease(event(64)));
    expect(move).toHaveBeenCalledWith('sun', '2026-09-14');
    expect(lock).toHaveBeenLastCalledWith(false);
  } finally { jest.useRealTimers(); }
});

function edgeDrag(to: string | null = null, mondayDone = false) {
  const fixture = plan([day('tue', { day_of_week: 2 }), day('wed', { day_of_week: 3 }), day('sun', { day_of_week: 7 }),
    ...(mondayDone ? [day('done', { week_number: 2, completed_at: '2026-09-14T10:00:00Z' })] : [])],
    { date_window: { from: '2026-09-07', to } });
  const move = jest.fn(), next = jest.fn(), select = jest.fn();
  act(() => { renderer = create(<><TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture)}
    onSelect={select} onMove={move} onNextPlan={next} /><Toast /></>); });
  act(() => renderer.root.findByProps({ testID: 'week-calendar' }).props.onLayout({ nativeEvent: { layout: { width: 292, height: 70 } } }));
  const source = renderer.root.findByProps({ testID: 'week-cell-2026-09-08' });
  const event = (pageX: number, pageY = 220, timestamp = 0) => ({ nativeEvent: { pageX, pageY, timestamp, locationX: 20, locationY: 46 } });
  act(() => source.props.onResponderGrant(event(106)));
  return {
    move, next, select, source,
    track: (x: number, y?: number) => act(() => source.props.onResponderMove(event(x, y, 100))),
    release: (x: number, y?: number, timestamp = 600) => act(() => source.props.onResponderRelease(event(x, y, timestamp))),
  };
}

test('a vertical swipe released 299ms after lift cancels even over a valid day', () => {
  const { track, release, move } = edgeDrag();
  track(148, 520);
  track(190, 520);
  release(190, 520, 399);
  expect(move).not.toHaveBeenCalled();
});

test('a quick vertical swipe over the blocked arrow skips the next-plan notice', () => {
  const { track, release, move } = edgeDrag('2026-09-13');
  track(360, 520);
  release(360, 520, 399);
  expect(move).not.toHaveBeenCalled();
  expect(copy()).not.toContain('Any later would overlap your next plan.');
});

test('returning to the original day after dragging away cancels silently', () => {
  const { track, release, move } = edgeDrag();
  track(190, 520);
  track(106, 520);
  release(106, 520);
  expect(move).not.toHaveBeenCalled();
  expect(copy()).not.toContain('Any later would overlap your next plan.');
});

test('hovering over training previews the new training date and offers the same adjacent dates to TalkBack', () => {
  const { track, release, move, source } = edgeDrag();
  expect(source.props.accessibilityActions).toContainEqual({ name: '2026-09-14', label: 'Move to Mon 9/14' });
  track(148);
  expect(renderer.root.findByProps({ testID: 'week-over-2026-09-09' })).toBeTruthy();
  expect(renderer.root.findByProps({ testID: 'week-preview-2026-09-10' })).toBeTruthy();
  release(148);
  expect(move).toHaveBeenCalledWith('tue', '2026-09-09');
});

test('edge turns stay within one week, can return and cancel on the arrow without leaving this plan', () => {
  jest.useFakeTimers();
  try {
    const { track, release, move, next } = edgeDrag();
    const wait = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
    track(20); wait(500);
    expect(copy()).toContain('7');
    track(360); wait(300); track(300); wait(200);
    expect(copy()).toContain('7');
    track(360); wait(450);
    expect(copy()).toContain('14');
    expect(renderer.root.findByProps({ testID: 'week-turn-left' })).toBeTruthy();
    track(361); wait(950);
    expect(copy()).toContain('14');
    track(200); track(20); wait(450);
    expect(copy()).toContain('7');
    track(200); track(360); wait(450);
    expect(copy()).toContain('14');
    release(360);
    expect(copy()).toContain('7');
    expect(move).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

test('a following plan keeps the right edge dark even with an ordinary next-plan arrow', () => {
  jest.useFakeTimers();
  try {
    const { track, release, move, next } = edgeDrag('2026-09-13');
    track(365);
    expect(renderer.root.findAllByProps({ testID: 'week-turn-right' })).toHaveLength(0);
    act(() => { jest.advanceTimersByTime(500); });
    expect(copy()).not.toContain('14');
    release(365);
    expect(next).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
  } finally { jest.useRealTimers(); }
});

test('moving beyond the right edge far above the strip keeps the arrow charging', () => {
  jest.useFakeTimers();
  try {
    const { track, release, move } = edgeDrag();
    track(360, -80); track(395, -80);
    act(() => { jest.advanceTimersByTime(450); });
    expect(copy()).toContain('14');
    track(64, 520);
    expect(renderer.root.findByProps({ testID: 'week-over-2026-09-14' })).toBeTruthy();
    release(64, 520);
    expect(move).toHaveBeenCalledWith('tue', '2026-09-14');
  } finally { jest.useRealTimers(); }
});

test('an already completed Monday does not hide the next-plan limit on the rest of that week', () => {
  const { track, release } = edgeDrag('2026-09-14', true);
  track(360);
  release(360);
  expect(copy()).toContain('Any later would overlap your next plan.');
});

test('same-date workouts from older plans stay reachable inside a single weekday slot', () => {
  const fixture = plan([
    day('first', { day_of_week: 2, shifted_to_date: '2026-09-10', completed_at: '2026-09-07T12:00:00Z' }),
    day('second', { day_of_week: 4 }),
  ]);
  const select = jest.fn();
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, 'first')} onSelect={select} />); });
  const second = renderer.root.findAll(node => node.props.onPress && node.props.accessibilityLabel?.startsWith('W1D2,'))[0];
  expect(second).toBeDefined();
  act(() => second.props.onPress());
  expect(select).toHaveBeenCalledWith('second');
  expect(copy().filter(value => value === 'Thu')).toHaveLength(1);
});

test('an unfinished second workout at a shared date can be dragged and has the same TalkBack actions', () => {
  const fixture = plan([day('first', { day_of_week: 2, completed_at: '2026-09-08T12:00:00Z' }),
    day('second', { day_of_week: 3, shifted_to_date: '2026-09-08' })], { date_window: { from: '2026-09-07', to: null } });
  const move = jest.fn();
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, 'first')}
    onSelect={jest.fn()} onMove={move} />); });
  act(() => renderer.root.findByProps({ testID: 'week-calendar' }).props.onLayout({ nativeEvent: { layout: { width: 292, height: 114 } } }));
  const second = renderer.root.findAll(node => node.props.accessibilityLabel?.startsWith('W1D2,'))[0];
  expect(second.props.accessibilityActions).toContainEqual({ name: '2026-09-14', label: 'Move to Mon 9/14' });
  const touch = (pageX: number) => ({ nativeEvent: { pageX, pageY: 200, timestamp: 0, locationX: 20, locationY: 22 } });
  act(() => second.props.onResponderGrant(touch(106)));
  act(() => second.props.onResponderMove(touch(148)));
  act(() => second.props.onResponderRelease(touch(148)));
  expect(move).toHaveBeenCalledWith('second', '2026-09-09');
});

test('135 a two-digit open count replaces the check and is announced until the last set', () => {
  const fixture = plan([day('past', { completed_at: '2026-09-07T12:00:00Z' })]);
  setLocaleOverride('zh');
  const render = (left: number) => <TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, 'past')}
    remainingByDay={new Map([['past', left]])} onSelect={jest.fn()} />;
  act(() => { renderer = create(render(14)); });
  const badge = renderer.root.findByProps({ testID: 'week-open-past' });
  expect(badge.findByType(Text).props.children).toBe(14);
  expect(StyleSheet.flatten(badge.props.style)).toMatchObject({ borderWidth: 1.5, minWidth: 19 });
  expect(renderer.root.findAll(node => node.props.accessibilityLabel?.includes('还有 14 组没做')).length).toBeGreaterThan(0);
  expect(renderer.root.findAllByProps({ name: 'check' })).toHaveLength(0);
  act(() => renderer.update(render(0)));
  expect(renderer.root.findAllByProps({ testID: 'week-open-past' })).toHaveLength(0);
  expect(renderer.root.findAllByProps({ name: 'check' }).length).toBeGreaterThan(0);
});
