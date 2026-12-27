import { afterEach, expect, jest, test } from '@jest/globals';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { setLocaleOverride, t } from '@/i18n';
import { ExercisePicker, type PickerExercise } from '..';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons/Feather', () => 'Icon');
let tree: ReactTestRenderer;
afterEach(() => {
  act(() => tree.unmount());
  setLocaleOverride(null);
});

const rows: PickerExercise[] = Array.from({ length: 1234 }, (_, index) => ({
  id: String(index), name: '高位下拉' + index, name_en: null, exercise_type: 'accessory', muscle_groups: ['back'],
  main_lift_family: null, is_competition_lift: false, competition_stance: null, created_by_coach_id: null,
  equipment: ['cable'], movement_pattern: ['vertical_pull'],
}));

test('only visible rows mount, feedback gets missing term and selections survive category/filter/search', () => {
  setLocaleOverride('zh');
  const feedback = jest.fn(), done = jest.fn();
  act(() => {
    tree = create(<ExercisePicker exercises={rows} counts={{ '3': 2 }} title="选择" searchPlaceholder="搜索"
      confirmLabel={n => t('picker.join', [n])} emptyLabel="请选择" onConfirm={done} onFeedback={feedback}
      blocked={{ '0': { subtitle: '不可选', message: '已有记录' } }} />);
  });
  const press = (id: string) => act(() => tree.root.findByProps({ testID: id }).props.onPress());
  press('exercise-3');
  press('category-all');
  expect(tree.root.findAllByProps({ testID: 'exercise-999' })).toHaveLength(0);
  press('exercise-0');
  expect(tree.root.findByProps({ accessibilityLiveRegion: 'polite' }).props.children).toBe('已有记录');
  press('picker-filter');
  press('equipment-machine');
  press('filter-done');
  press('clear-filter');
  const search = (q: string) => act(() => tree.root.findByType(TextInput).props.onChangeText(q));
  search('rdl zz');
  press('missing-exercise');
  expect(feedback).toHaveBeenCalledWith('rdl zz');
  search('下拉999');
  press('exercise-999');
  press('picker-confirm');
  expect(done).toHaveBeenCalledWith(['3', '999']);
  press('remove-3');
  press('picker-confirm');
  expect(done).toHaveBeenLastCalledWith(['999']);
  expect(t('picker.join', [1], 'en')).toBe('Add · 1 exercise');
  expect(t('picker.filter', [], 'zh-Hant')).toBe('篩選');
});

test('failure can retry and the sheet can leave a category with zero matches without losing selection', () => {
  setLocaleOverride('zh');
  const retry = jest.fn();
  const props = { title: 'Pick', searchPlaceholder: 'Find', confirmLabel: String, emptyLabel: 'Pick one',
    onConfirm: jest.fn(), onFeedback: jest.fn(), onClose: jest.fn(), initialSelected: ['0'] };
  act(() => { tree = create(<ExercisePicker {...props} exercises={[]} onRetry={retry} />); });
  const press = (id: string) => act(() => tree.root.findByProps({ testID: id }).props.onPress());
  press('retry');
  expect(retry).toHaveBeenCalled();
  act(() => tree.update(<ExercisePicker {...props} exercises={[
    rows[0], { ...rows[1], muscle_groups: ['quad'], equipment: ['machine'] },
  ]} />));
  press('category-back');
  press('picker-filter');
  expect(tree.root.findByProps({ testID: 'filter-reset' }).props.disabled).toBe(true);
  press('equipment-machine');
  expect(tree.root.findByProps({ testID: 'filter-apply' }).props.label).toBe('这一类没有，看全部 1 个');
  press('filter-apply');
  expect(tree.root.findByProps({ testID: 'category-all' }).props.accessibilityState.selected).toBe(true);
  press('picker-confirm');
  expect(props.onConfirm).toHaveBeenCalledWith(['0']);
});

test('an editable title shows a pencil and a derived name, and a header replaces the bar', () => {
  setLocaleOverride('zh');
  const rename = jest.fn();
  const props = { exercises: rows.slice(0, 3), title: '', searchPlaceholder: '搜索', confirmLabel: String,
    emptyLabel: '请选择', onConfirm: jest.fn(), onFeedback: jest.fn(), onClose: jest.fn() };
  const icons = (name: string) => tree.root.findAll(node => (node.type as unknown) === 'Icon' && node.props.name === name);
  act(() => { tree = create(<ExercisePicker {...props} onTitleChange={rename} titlePlaceholder="背日" />); });
  const field = tree.root.findAllByType(TextInput).find(input => input.props.testID === 'picker-title')!;
  expect([field.props.placeholder, field.props.accessibilityLabel, icons('edit-2').length]).toEqual(['背日', '背日', 1]);
  act(() => field.props.onChangeText('拉的一天'));
  expect(rename).toHaveBeenCalledWith('拉的一天');
  act(() => tree.update(<ExercisePicker {...props} title="选择" header={<Text>动作</Text>} />));
  expect(tree.root.findAllByProps({ children: '动作' }).length).toBeGreaterThan(0);
  expect([icons('message-square').length, icons('edit-2').length]).toEqual([0, 0]);
});
