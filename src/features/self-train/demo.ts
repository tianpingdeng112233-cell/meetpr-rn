import type { Exercise } from '@/api/domains/exercises';
import { offsetDate } from '@/domain/plan/week-strip';
import { t } from '@/i18n';
import { autoName, workoutDate } from './calculations';
import { start, type Row } from './engine';
import { initial } from './sync';

export function demoState(persona: 'new' | 'regular' | 'coached', today = workoutDate()) {
  const state = initial();
  state.mode = persona === 'coached' ? 'coached' : 'self';
  state.choice = persona === 'new';
  state.available = true;
  const exercises = [
    [t('self.exercise.0', [], 'zh'), t('self.exercise.0', [], 'en'), 'squat'],
    [t('self.exercise.1', [], 'zh'), t('self.exercise.1', [], 'en'), 'bench'],
    [t('self.exercise.2', [], 'zh'), t('self.exercise.2', [], 'en'), 'deadlift'],
    [t('self.exercise.3', [], 'zh'), t('self.exercise.3', [], 'en')],
    [t('self.exercise.4', [], 'zh'), t('self.exercise.4', [], 'en')],
    [t('self.exercise.5', [], 'zh'), t('self.exercise.5', [], 'en')],
    [t('self.exercise.6', [], 'zh'), t('self.exercise.6', [], 'en')],
    [t('self.exercise.7', [], 'zh'), t('self.exercise.7', [], 'en'), 'bench'],
    [t('self.exercise.8', [], 'zh'), t('self.exercise.8', [], 'en')],
  ].map(
    ([name, name_en, family], index): Exercise => ({
      id: 'demo-' + index,
      name,
      name_en,
      exercise_type: index < 3 ? 'main_lift' : family ? 'main_lift_variation' : 'accessory',
      main_lift_family: (family ?? null) as Exercise['main_lift_family'],
      is_competition_lift: index < 3,
      competition_stance: index === 2 ? 'conventional' : null,
      muscle_groups: [
        ['quad', 'chest', 'hamstring', 'back', 'chest', 'quad', 'triceps', 'triceps', 'hamstring'][index],
      ],
      movement_pattern: [
        [
          'squat',
          'horizontal_push',
          'hip_hinge',
          'horizontal_pull',
          'horizontal_push',
          'squat',
          'other',
          'horizontal_push',
          'other',
        ][index],
      ],
      equipment: [
        ['barbell', 'barbell', 'barbell', 'barbell', 'dumbbell', 'machine', 'cable', 'barbell', 'machine'][
          index
        ],
      ],
      created_by_coach_id: null,
      created_at: new Date().toISOString(),
    }),
  );
  state.catalog = Object.fromEntries(exercises.map((e) => [e.id, e]));
  if (persona === 'new') {
    state.days = [[0, 1], [2]].map((ids, position) => ({
      id: 'day' + position,
      name: autoName(ids.map((i) => exercises[i])),
      position,
      exercise_ids: ids.map((i) => exercises[i].id),
    }));
    return state;
  }
  function add(
    day: number,
    duration: number,
    main: number,
    kg: number,
    rpe: number,
    extra?: [number, number, number, number | null],
  ) {
    const date = offsetDate(today, day - 27);
    const at = Date.parse(date + 'T17:00:00');
    const w = start('demo' + day, [], at, []);
    w.coached = day <= 11;
    w.name = w.coached
      ? null
      : t('self.dayName.suffix', [
          t((['self.dayName.squat', 'self.dayName.bench', 'self.dayName.deadlift'] as const)[main]),
        ]);
    w.nameSource = w.name ? 'fixed' : 'automatic';
    w.finished_at = w.ended_at = new Date(at + duration * 60000).toISOString();
    const rows = (weight_kg: number, reps: number, rpe: number | null, n = 1, is_warmup = false): Row[] =>
      Array.from({ length: n }, () => ({
        key: w.nextKey++,
        is_warmup,
        weight_kg,
        reps,
        rpe,
        completed_at: new Date(at + w.nextKey * 180000).toISOString(),
      }));
    const warm = (a: number, b: number) => rows(a, b, null, 1, true);
    const sets =
      main === 0
        ? [...warm(60, 8), ...warm(100, 5), ...rows(kg, 5, rpe, 4)]
        : main === 1
          ? [...warm(40, 10), ...warm(70, 5), ...rows(kg, 5, rpe, 5)]
          : [...warm(100, 5), ...rows(kg, 3, rpe, 3)];
    w.exercises = [{ exercise_id: exercises[main].id, note: null, sets }];
    if (extra)
      w.exercises.push({
        exercise_id: exercises[extra[0]].id,
        note: null,
        sets: rows(extra[1], extra[2], extra[3], 3),
      });
    if (w.coached) state.coached.push(w);
    else state.workouts[w.id] = w;
  }
  add(25, 52, 2, 170, 8, [3, 70, 8, 8]);
  add(23, 58, 1, 95, 8, [4, 28, 10, 8]);
  if (persona === 'regular') {
    add(21, 64, 0, 140, 8, [5, 180, 10, 8]);
    add(18, 49, 2, 165, 8, [3, 70, 8, 8]);
    add(16, 55, 1, 92.5, 8, [6, 25, 12, null]);
    add(14, 61, 0, 137.5, 8, [5, 170, 10, 8]);
  }
  add(11, 55, 2, 160, 7.5);
  add(9, 60, 1, 90, 7.5, [7, 75, 8, 7]);
  add(7, 66, 0, 135, 7.5, [8, 40, 12, 8]);
  add(4, 50, 2, 155, 7);
  add(2, 57, 1, 87.5, 7);
  for (let k = 0; k < 23; k++) {
    const day = -7 * k,
      x = 135 - 2.5 * Math.floor(k / 2);
    add(day, 62, 0, x, k % 3 ? 7.5 : 8, [8, 40, 12, 8]);
    if (k) {
      add(day + 2, 54, 1, x - 45, k % 2 ? 8 : 7.5);
      add(day + 4, 51, 2, x + 22.5, 7);
    }
  }
  return state;
}
