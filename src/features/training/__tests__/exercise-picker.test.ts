import { expect, test } from '@jest/globals';
import type { SetLog } from '@/api/domains/sets';
import { practiceCounts } from '../exercise-picker';

test('141 frequent counts distinct training days including added sets, excluding warmups and fills', () => {
  const log = { exercise_id: 'curl', logged_date: '2026-12-20', completed: true, plan_exercise_id: 'p' };
  expect(practiceCounts([
    log, { ...log, set_index: 1 }, { ...log, logged_date: '2026-12-21', adhoc: true, plan_day_id: 'other' },
    { ...log, logged_date: '2026-12-22', is_warmup: true }, { ...log, logged_date: '2026-12-23', assumed: true },
    { ...log, logged_date: '2026-12-24', filled_by: 'hold' }, { ...log, logged_date: '2026-12-25', completed: false },
  ] as SetLog[])).toEqual({ curl: 2 });
});

test('fix1 frequent counts use distinct plan_session_id even with the same date and code', () => {
  const log = { exercise_id: 'bench', logged_date: '2026-12-20', completed: true, plan_week_number: 1, plan_day_number: 1 };
  expect(practiceCounts([
    { ...log, plan_session_id: 'first' }, { ...log, plan_session_id: 'second' },
    { ...log, plan_session_id: 'first', set_index: 1 },
  ] as SetLog[])).toEqual({ bench: 2 });
});

test('fix1 frequent counts fall back to date and numbers before legacy added-set owners', () => {
  const log = { exercise_id: 'bench', logged_date: '2026-12-20', completed: true,
    plan_session_id: null, plan_week_number: 1, plan_day_number: 1 };
  expect(practiceCounts([
    { ...log, plan_exercise_id: 'bench-plan' }, { ...log, plan_day_id: 'day', adhoc: true },
    { ...log, plan_day_number: 2 },
  ] as SetLog[])).toEqual({ bench: 2 });
});
