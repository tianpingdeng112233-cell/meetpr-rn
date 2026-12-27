import type { Exercise } from '@/api/domains/exercises';
import { exerciseDisplayName, getLocale, matchesExerciseSearch } from '@/i18n';

export type PickerExercise = Omit<Exercise, 'created_at'>;
export type PracticeCounts = Readonly<Record<string, number>>;
export const sections = [
  ['picker.secLifts', ['squat', 'bench', 'deadlift']],
  ['picker.secLower', ['quad', 'glute', 'hamstring', 'adductor', 'hip', 'hip_flexor', 'calf', 'tibialis']],
  ['picker.secPush', ['chest', 'shoulder', 'triceps']],
  ['picker.secPull', ['back', 'biceps', 'trap', 'forearm', 'grip']],
  ['picker.secCore', ['core', 'mobility', 'cardio']],
] as const;
export type Category = typeof sections[number][1][number] | 'all' | 'frequent';
const muscles = new Set<string>(sections.slice(1).flatMap(([, keys]) => [...keys]));

export function exerciseCategory(exercise: PickerExercise): Category | undefined {
  if (exercise.main_lift_family) return exercise.main_lift_family;
  const first = exercise.muscle_groups?.[0];
  if (exercise.exercise_type === 'accessory' && first && muscles.has(first)) return first as Category;
}

function rank(exercise: PickerExercise) {
  if (!exercise.is_competition_lift) return 4;
  if (exercise.main_lift_family === 'squat') return 0;
  if (exercise.main_lift_family === 'bench') return 1;
  return exercise.competition_stance === 'sumo' ? 3 : 2;
}

export function buildPicker(exercises: readonly PickerExercise[], counts: PracticeCounts) {
  const compare = new Intl.Collator(getLocale()).compare;
  const all = exercises.filter(x => x.created_by_coach_id === null).map(x => ({
    ...x, label: exerciseDisplayName(x), category: exerciseCategory(x), times: counts[x.id] ?? 0,
  })).sort((a, b) => rank(a) - rank(b) || compare(a.label, b.label));
  const frequent = all.filter(x => x.times > 0).sort((a, b) => rank(a) - rank(b) || b.times - a.times);
  const initial: Category = frequent.length ? 'frequent' : 'all';
  return { all, frequent, initial };
}

export type Filters = { equipment?: string; pattern?: string };
type Picker = ReturnType<typeof buildPicker>;
export type PickerItem = Picker['all'][number];

export function patterns(exercise: PickerExercise) {
  const values = exercise.movement_pattern;
  return typeof values === 'string' ? [values] : values ?? [];
}

function totals(items: PickerItem[]) {
  const counts: Partial<Record<Category, number>> = { all: items.length, frequent: 0 };
  for (const { times, category } of items) {
    if (times) counts.frequent!++;
    if (category) counts[category] = (counts[category] ?? 0) + 1;
  }
  return counts;
}

export function filterPicker(picker: Picker, category: Category, query: string, filters: Filters, ids: readonly string[]) {
  const { equipment, pattern } = filters;
  const term = query.trim();
  const matches = (x: PickerItem) =>
    (!equipment || x.equipment?.includes(equipment)) && (!pattern || patterns(x).includes(pattern)) &&
    (!term || matchesExerciseSearch(x.name, term) || (!!x.name_en && matchesExerciseSearch(x.name_en, term)));
  const all = picker.all.filter(matches);
  const items = term || category === 'all' ? all : category === 'frequent'
    ? picker.frequent.filter(matches) : all.filter(x => x.category === category);
  const chosen = new Set(ids);
  return { items, total: all.length, available: totals(all), selected: totals(picker.all.filter(x => chosen.has(x.id))) };
}

export type BlockedExercises = Readonly<Record<string, { subtitle: string; message: string }>>;
export function toggleSelection(ids: readonly string[], id: string, blocked?: BlockedExercises) {
  if (blocked?.[id]) return { ids, message: blocked[id].message };
  return { ids: ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id] };
}
