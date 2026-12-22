import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, Text } from 'react-native';
import { day, plan } from '@/domain/plan/test-fixtures';
import { trainingWeekStrip } from '@/domain/plan/week-strip';
import { setLocaleOverride } from '@/i18n';
import { TrainingWeekStrip } from '../TrainingWeekStrip';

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

test('rest and training dates reserve the same circle height on regular and scrolling weeks', () => {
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
  ], { week_date_options: [{ week_number: 1, dates: ['2026-09-07', '2026-09-09', '2026-09-10'] }] });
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
  expect(cell.props.accessibilityActions).toHaveLength(2);
  act(() => cell.props.onAccessibilityAction({ nativeEvent: { actionName: '2026-09-10' } }));
  expect(move).toHaveBeenCalledWith('lift', '2026-09-10');
});

test('only a permitted cell lights up and dropping outside cancels the drag', () => {
  const { select, move } = adjustableStrip();
  const cell = () => renderer.root.findAllByProps({ testID: 'week-cell-2026-09-09' })[0].props;
  const event = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY, locationX: 20, locationY: 46 } });
  act(() => cell().onResponderGrant(event(140, 230)));
  act(() => cell().onResponderMove(event(182, 230)));
  expect(renderer.root.findAllByProps({ testID: 'week-over-2026-09-10' }).length).toBeGreaterThan(0);
  act(() => cell().onResponderRelease(event(182, 500)));
  expect(select).not.toHaveBeenCalled();
  expect(move).not.toHaveBeenCalled();
});
