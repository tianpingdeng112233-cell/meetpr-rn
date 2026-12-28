import { afterEach, beforeEach, expect, test } from '@jest/globals';
import { setLocaleOverride } from '@/i18n';
import { toggleSelection, filterPicker, buildPicker, exerciseCategory, type PickerExercise } from '../model';

beforeEach(() => setLocaleOverride('zh'));
afterEach(() => setLocaleOverride(null));

const row: PickerExercise = {
  id: 'row', name: '高位下拉', name_en: 'Pulldown', exercise_type: 'accessory',
  muscle_groups: ['back', 'biceps'], equipment: ['cable'], movement_pattern: ['vertical_pull'],
  main_lift_family: null, is_competition_lift: false, competition_stance: null, created_by_coach_id: null,
};
const lifts = (['squat', 'bench', 'deadlift', 'deadlift'] as const).map((family, i) => ({
  ...row, name: ['竞技深蹲', '竞技卧推', '传统硬拉', '相扑硬拉'][i], id: String(i),
  name_en: null, exercise_type: 'main_lift', main_lift_family: family, is_competition_lift: true,
  competition_stance: [null, null, 'conventional', 'sumo'][i],
}));
const other = { ...row, id: 'a', name: '哑铃划船', name_en: 'Row', equipment: ['machine'], movement_pattern: 'other' };
const catalog = [row, other, ...lifts.slice().reverse(), { ...row, id: 'private', created_by_coach_id: 'coach' }];

test('system catalog uses family or first muscle and puts competition lifts first', () => {
  const picker = buildPicker(catalog, {});
  expect(exerciseCategory(row)).toBe('back');
  expect(exerciseCategory(lifts[2])).toBe('deadlift');
  expect(picker.initial).toBe('all');
  expect(picker.all.map(x => x.id)).toEqual(['0', '1', '2', '3', 'row', 'a']);
  const experienced = buildPicker(catalog, { row: 6, a: 10, '1': 1 });
  expect(experienced.initial).toBe('frequent');
  expect(experienced.frequent.map(x => x.id)).toEqual(['1', 'a', 'row']);
});

test('filter counts, selections and cross-category searches use the same catalog', () => {
  const picker = buildPicker(catalog, { row: 2 });
  const filtered = filterPicker(picker, 'bench', '', { equipment: 'machine', pattern: 'other' }, ['row', 'a']);
  expect(filtered.items).toHaveLength(0);
  expect(filtered.total).toBe(1);
  expect(filtered.available.back).toBe(1);
  expect(filtered.selected.back).toBe(2);
  expect(filtered.available.frequent).toBe(0);
  for (const query of ['高位', '滑轮下拉', 'PULLDOWN']) {
    const result = filterPicker(picker, 'bench', query, { equipment: 'cable', pattern: 'vertical_pull' }, []);
    expect(result.items.map(x => x.id)).toEqual(['row']);
  }
});

test('a blocked tap only gives its hint and removing then reselecting appends at the end', () => {
  const ids = ['a', 'row'];
  expect(toggleSelection(ids, '1', { '1': { subtitle: 'Added', message: 'Already added' } })).toEqual({
    ids, message: 'Already added',
  });
  const removed = toggleSelection(ids, 'a');
  expect(removed.ids).toEqual(['row']);
  expect(toggleSelection(removed.ids, 'a').ids).toEqual(['row', 'a']);
});
