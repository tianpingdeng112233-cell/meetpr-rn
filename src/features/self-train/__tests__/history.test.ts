import { expect, test } from '@jest/globals';
import samples from '../../../../specs/140-self-train/contract-samples.json';
import type { Exercise } from '@/api/domains/exercises';
import type { SetLog } from '@/api/domains/sets';
import { fromWire } from '../engine';
import { coachedHistory, records, manualEntry, estimates, prLift } from '../history';
import { trainingLogCSV } from '../../account/csv';
const w = fromWire(samples.morning.response);
const id = w.exercises[0].exercise_id;
const squat = {
  id,
  name: '竞技深蹲',
  name_en: 'Squat',
  main_lift_family: 'squat',
  competition_stance: null,
  is_competition_lift: true,
  created_by_coach_id: null,
} as Exercise;
const catalog = { [id]: squat };
test('coach rows exclude assumed and unchecked, no coach note, export appends self rows', () => {
  const log = {
    exercise_id: id,
    logged_date: '2026-01-01',
    logged_at: '2026-01-01T11:00:00Z',
    completed: true,
    reps: 5,
    weight_kg: '150',
    rpe: null,
  } as SetLog;
  const rows = coachedHistory([log, { ...log, completed: false }, { ...log, assumed: true }]);
  expect(rows[0].exercises[0].sets).toHaveLength(1);
  expect(rows[0].name).toBeNull();
  const csv = trainingLogCSV([log], new Map([[id, squat]]), [w]);
  expect(csv.split('\n')).toHaveLength(5);
  expect(csv).toContain('2026-01-02,竞技深蹲,Squat,3,190,0,10,true,true,true');
});
test('manual PR reuses same-day id until next training, variants only affect e1RM', () => {
  const p = manualEntry([], [], 'squat', 200, '2026-01-02T06:00:00Z', 'a');
  expect(manualEntry([p], [], 'squat', 210, '2026-01-02T07:00:00Z', 'b').id).toBe('a');
  expect(manualEntry([p], [w], 'squat', 210, '2026-01-02T09:00:00Z', 'b').id).toBe('b');
  expect(records([w], catalog, [p], 'squat').current).toBe(200);
  expect(records([w], catalog, [], 'squat').current).toBe(185.25);
  const high = { ...squat, name: '高杠深蹲', competition_stance: 'high_bar' };
  expect(prLift(high)).toBeNull();
  expect(estimates([w], { [id]: high }).squat).toHaveLength(1);
});
