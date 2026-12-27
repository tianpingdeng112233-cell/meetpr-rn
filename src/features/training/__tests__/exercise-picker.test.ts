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
