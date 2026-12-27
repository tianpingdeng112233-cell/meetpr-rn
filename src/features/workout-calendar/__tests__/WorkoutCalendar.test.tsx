import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { Dimensions, StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { setLocaleOverride } from '@/i18n';
import { WorkoutCalendar, type WorkoutCalendarProps } from '..';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons/Feather', () => 'Icon');

let tree: ReactTestRenderer;
beforeEach(async () => { setLocaleOverride('zh'); await AsyncStorage.clear(); });
afterEach(() => {
  if (tree) act(() => tree.unmount());
  setLocaleOverride(null);
  jest.restoreAllMocks();
});
const press = (id: string) => act(() => { tree.root.findByProps({ testID: id }).props.onPress(); });
const texts = () => tree.root.findAllByType(Text).flatMap(x => x.props.children);
const base: WorkoutCalendarProps = {
  startMonth: '2024-01', endMonth: '2027-02', today: '2026-12-27', storageKey: 'a',
  days: {}, renderList: date => <Text>{date}</Text>,
};
async function render(props: WorkoutCalendarProps) {
  await act(async () => { tree = create(<WorkoutCalendar {...props} />); });
}

test('a three-year grid mounts near today, exposes separate targets and remembers the chosen detail level', async () => {
  const day = jest.fn(), jump = jest.fn(), label = jest.fn(), move = jest.fn();
  const date = base.today;
  const props: WorkoutCalendarProps = { ...base, days: {
    [date]: { onPress: day, entries: [
      { kind: 'label', style: 'green', text: 'W1D1', onPress: label, moves: [{ name: 'Bench', onPress: move,
        segments: ['140', '120', '110', '100'].map(weight => ({ setsReps: '3×5', weight })) }] },
      { kind: 'jump', text: '31', accessibilityLabel: 'Moved to 31', onPress: jump },
    ] },
  } };
  await render(props);
  expect(texts()).toContain('W1D1');
  expect(texts()).not.toContain('Bench');
  expect(tree.root.findAllByProps({ testID: 'day-2024-01-01' })).toHaveLength(0);
  expect(tree.root.findByProps({ testID: 'day-' + date }).props.accessibilityLabel).toContain('Moved to 31');
  press('day-' + date);
  press('entry-' + date + '-0');
  press('entry-' + date + '-1');
  press('calendar-mode');
  press('mode-detail');
  press('move-' + date + '-0-0');
  for (const handler of [day, jump, label, move]) expect(handler).toHaveBeenCalledTimes(1);
  expect(texts()).toContain('Bench');
  expect(texts()).toContain('110…');
  expect(texts()).not.toContain('100');
  expect(await AsyncStorage.getItem('a')).toBe('detail');
  await act(async () => tree.update(<WorkoutCalendar {...props} storageKey="b" />));
  expect(texts()).not.toContain('Bench');
  await act(async () => tree.update(<WorkoutCalendar {...props} />));
  expect(texts()).toContain('Bench');
});

test('the list selects a day, changes year within bounds, and returns to today', async () => {
  await AsyncStorage.setItem('a', 'list');
  await render(base);
  press('day-2026-12-12');
  expect(texts()).toContain('2026-12-12');
  press('calendar-month');
  press('next-year');
  expect(tree.root.findByProps({ testID: 'month-2027-03' }).props.disabled).toBe(true);
  press('month-2027-02');
  expect(texts()).toContain('2027-02-01');
  press('calendar-today');
  expect(texts()).toContain('2026-12-27');
});

test('restoring detail opens on today even after several tall weeks', async () => {
  await AsyncStorage.setItem('a', 'detail');
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 670, fontScale: 1, scale: 2 });
  const moves = Array.from({ length: 9 }, () => ({ name: 'Bench', segments: [{ setsReps: '3×5', weight: '140' }] }));
  const entries = [{ kind: 'label', style: 'outline', text: 'A', moves }] as const;
  await render({ ...base, today: '2026-12-31', days: {
    '2026-12-01': { entries }, '2026-12-07': { entries }, '2026-12-14': { entries }, '2026-12-21': { entries },
  } });
  expect(tree.root.findAllByProps({ testID: 'calendar-today' })).toHaveLength(0);
});

test('pinch crosses zoom thresholds and horizontal list swipes change month', async () => {
  const change = jest.fn();
  await render({ ...base, onModeChange: change });
  act(() => fireGestureHandler(getByGestureTestId('calendar-pinch'), [
    { scale: 1, focalY: 175 }, { scale: 1.35, focalY: 175 },
  ]));
  expect(change).toHaveBeenCalledWith('moves');
  press('calendar-mode');
  press('mode-list');
  act(() => fireGestureHandler(getByGestureTestId('calendar-swipe'), [{ translationX: 0 }, { translationX: -85 }]));
  expect(texts()).toContain('2027-01-01');
});

test('days in a short week keep the columns of a full week', async () => {
  await render(base);
  let row = tree.root.findAllByProps({ testID: 'day-2026-12-31' })[0];
  while (row.children.length !== 7) row = row.parent!;
  const cells = row.children.map(cell => StyleSheet.flatten((cell as typeof row).props.style));
  expect(cells.map(cell => [cell.flex, cell.paddingHorizontal])).toEqual(Array(7).fill([1, 1]));
});
