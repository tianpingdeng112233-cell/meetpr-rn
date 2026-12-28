import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';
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
afterEach(() => { act(() => renderer?.unmount()); jest.useRealTimers(); setLocaleOverride(null); });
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

function adjustableStrip(readOnly = false) {
  const fixture = plan([
    day('done', { completed_at: '2026-09-07T12:00:00Z' }), day('lift', { day_of_week: 3 }),
    day('next', { week_number: 2 }),
  ], { date_window: { from: '2026-09-07', to: null } });
  const select = jest.fn(), open = jest.fn();
  act(() => { renderer = create(<TrainingWeekStrip plan={fixture} strip={trainingWeekStrip(fixture, null, '2026-09-08')}
    readOnly={readOnly} onSelect={select} onOpenCalendar={open} />); });
  return { select, open };
}

const pressCell = (date: string) => renderer.root.findAll(node => typeof node.type === 'string' &&
  node.props.testID === 'week-cell-' + date)[0].props;
const touch = (x = 0, y = 0) => ({ persist() {}, currentTarget: { measure: (callback: (...args: number[]) => void) => callback(0, 0, 44, 70, 120, 184) }, nativeEvent: {
  pageX: 140 + x, pageY: 230 + y, locationX: 20 + x, locationY: 46 + y,
} });

test.each(['2026-09-07', '2026-09-08', '2026-09-09'])('143 holding %s for 400ms opens once without a release tap', date => {
  jest.useFakeTimers();
  const { select, open } = adjustableStrip();
  const cell = pressCell(date);
  act(() => cell.onResponderGrant(touch()));
  act(() => { jest.advanceTimersByTime(399); });
  expect(open).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(1); });
  expect(open).toHaveBeenCalledWith('lift');
  act(() => cell.onResponderRelease(touch()));
  expect(select).not.toHaveBeenCalled();
  expect(open).toHaveBeenCalledTimes(1);
});

test('143 a short tap selects, moving more than 10 points cancels and every cell has Change date', () => {
  jest.useFakeTimers();
  const { select, open } = adjustableStrip();
  const cell = pressCell('2026-09-09');
  act(() => cell.onResponderGrant(touch()));
  act(() => cell.onResponderRelease(touch(5)));
  expect(select).toHaveBeenCalledWith('lift');
  act(() => cell.onResponderGrant(touch()));
  act(() => cell.onResponderMove(touch(0, 11)));
  act(() => { jest.advanceTimersByTime(410); });
  act(() => cell.onResponderRelease(touch(0, 11)));
  expect(open).not.toHaveBeenCalled();
  expect(select).toHaveBeenCalledTimes(1);
  for (const d of ['07', '08', '09', '10', '11', '12', '13']) {
    const props = pressCell('2026-09-' + d);
    expect(props.accessibilityActions).toContainEqual({ name: 'changeDate', label: 'Change date' });
  }
  act(() => pressCell('2026-09-08').onAccessibilityAction({ nativeEvent: { actionName: 'changeDate' } }));
  expect(open).toHaveBeenCalledWith('lift');
});

test('143 a read-only strip never offers Change date', () => {
  adjustableStrip(true);
  expect(pressCell('2026-09-09').accessibilityActions).toBeUndefined();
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

test('143 a quick horizontal swipe pages from a workout while a vertical swipe stays with the scroll view', () => {
  const { select, open } = adjustableStrip();
  const cell = pressCell('2026-09-09');
  const row = renderer.root.findAll(node => typeof node.type === 'string' && !!node.props.onMoveShouldSetResponderCapture)[0].props;
  const move = (dx: number, dy: number, time: number) => ({ ...touch(dx, dy), touchHistory: {
    numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time, touchBank: [{
      touchActive: true, previousPageX: 140, previousPageY: 230, currentPageX: 140 + dx, currentPageY: 230 + dy, currentTimeStamp: time,
    }],
  } });
  act(() => cell.onResponderGrant(touch()));
  expect(row.onMoveShouldSetResponderCapture(move(2, 50, 1))).toBe(false);
  act(() => cell.onResponderTerminate(touch(2, 50)));
  act(() => cell.onResponderGrant(touch()));
  const swipe = move(-52, 1, 2);
  row.onStartShouldSetResponderCapture({ nativeEvent: { touches: [touch().nativeEvent] }, touchHistory: swipe.touchHistory });
  expect(row.onMoveShouldSetResponderCapture(swipe)).toBe(true);
  act(() => { cell.onResponderTerminate(swipe); row.onResponderGrant(swipe); row.onResponderRelease(swipe); });
  expect(select).toHaveBeenCalledWith('next');
  expect(open).not.toHaveBeenCalled();
});
