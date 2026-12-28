import { periodStats } from '../metrics';
import { expect, test } from '@jest/globals';
import samples from '../../../../specs/140-self-train/contract-samples.json';
import type { Exercise } from '@/api/domains/exercises';
import type { SetLog } from '@/api/domains/sets';
import { fromWire } from '../engine';
import { brokenPR, coachedHistory, records, manualEntry, estimates, competitionFamily } from '../history';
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
test('manual PR reuses same-day id until next training, competition stances count', () => {
  const p = manualEntry([], [], 'squat', 200, '2026-01-02T06:00:00Z', 'a');
  expect(manualEntry([p], [], 'squat', 210, '2026-01-02T07:00:00Z', 'b').id).toBe('a');
  expect(manualEntry([p], [w], 'squat', 210, '2026-01-02T09:00:00Z', 'b').id).toBe('b');
  expect(records([w], catalog, [p], 'squat').current).toBe(200);
  expect(records([w], catalog, [], 'squat').current).toBe(185.25);
  const high = { ...squat, name: '高杠深蹲', competition_stance: 'high_bar' };
  expect(records([w], { [id]: high }, [], 'squat').current).toBe(185.25);
  expect(estimates([w], { [id]: high }).squat).toHaveLength(1);
});

test('failed coach set without completed counts once, excluding system fills', () => {
  const failed = {
    exercise_id: id,
    logged_date: '2026-01-02',
    logged_at: '2026-01-02T09:00:00Z',
    failed: true,
    completed: false,
    weight_kg: '190',
    reps: 1,
    rpe: null,
  } as SetLog;
  const rows = coachedHistory([failed, { ...failed, assumed: true }, { ...failed, filled_by: 'silent' }]);
  expect(rows[0]?.exercises[0].sets).toEqual([expect.objectContaining({ reps: 0, weight_kg: 190 })]);
  expect(records(rows, catalog, [], 'squat').current).toBeNull();
  expect(estimates(rows, catalog).squat).toEqual([]);
});

test('CSV keeps columns, quotes names and appends checked self rows once including backfill and failures', () => {
  const draft = fromWire(samples.evening.response);
  const csv = trainingLogCSV([], new Map([[id, { name: 'A, "B"', name_en: null }]]), [
    { ...w, coached: true },
    { ...w, backfilled: true },
    draft,
  ]);
  expect(csv.split('\n')[0]).toBe('date,exercise,exercise_en,set_index,weight_kg,reps,rpe,completed,failed,adhoc');
  expect(csv.split('\n')).toHaveLength(5);
  expect(csv).toContain('2026-01-02,"A, ""B""",,3,190,0,10,true,true,true');
});

test('stats use the same rolling e1RM as the chart, clip weeks and exclude untimed sessions from averages', () => {
  const list = [w, { ...w, backfilled: true, workout_date: '2026-01-05' }];
  const stats = periodStats(
    list,
    {
      squat: [
        ['2025-12-21', 150],
        ['2026-01-02', 145],
        ['2026-01-05', 140],
      ],
      bench: [],
      deadlift: [],
    },
    '2026-01',
    false,
    '2026-01-06',
  );
  expect(stats.changes[0]).toEqual({ key: 'squat', first: 150, last: 150 });
  expect(stats.rows.map((r) => [r.period, r.count])).toEqual([
    ['1–4', 1],
    ['5–11', 1],
  ]);
  expect(stats.average).toBe(stats.rows[0].average);
  expect(stats.rows[1].average).toBeNull();
});

test('P15 post-midnight manual PR and later set replay on one training date', () => {
  const entry = manualEntry([], [], 'squat', 90, '2026-12-27T00:05:00', 'a');
  const base = w.exercises[0].sets[1];
  const result = records(
    [
      {
        ...w,
        workout_date: '2026-12-26',
        exercises: [
          {
            ...w.exercises[0],
            sets: [
              { ...base, weight_kg: 100, completed_at: '2026-12-26T23:00:00' },
              { ...base, weight_kg: 110, completed_at: '2026-12-27T01:00:00' },
            ],
          },
        ],
      },
    ],
    catalog,
    [entry],
    'squat',
  );
  expect(result.points).toEqual([['2026-12-26', 110]]);
  expect(entry.entry_date).toBe('2026-12-26');
});

test('P17 annual total only uses days with three concurrent rolling values', () => {
  const points = {
    squat: [
      ['2026-01-01', 100],
      ['2026-01-02', 110],
    ],
    bench: [
      ['2026-05-01', 80],
      ['2026-05-02', 85],
    ],
    deadlift: [
      ['2026-09-01', 120],
      ['2026-09-02', 130],
    ],
  };
  const total = () => periodStats([], points, '2026-01', true, '2026-12-27').changes.at(-1);
  expect(total()).toEqual({ key: 'total', first: null, last: null });
  points.squat.push(['2026-09-01', 105]);
  points.bench.push(['2026-09-01', 90]);
  expect(total()).toEqual({ key: 'total', first: 315, last: 325 });
});

test('P15 clamp ticks to their assigned 04:00 day and preserve in-range coached times', () => {
  const entry = manualEntry([], [], 'squat', 90, '2026-12-27T01:00:00', 'a');
  const replay = (at: string, kind: 'backfilled' | 'coached' | 'ordinary') =>
    records(
      [
        {
          ...w,
          workout_date: '2026-12-26',
          backfilled: kind === 'backfilled',
          coached: kind === 'coached',
          exercises: [{ ...w.exercises[0], sets: [{ ...w.exercises[0].sets[1], weight_kg: 150, completed_at: at }] }],
        },
      ],
      catalog,
      [entry],
      'squat',
    ).points;
  expect(replay('2026-12-28T08:00:00', 'backfilled')).toEqual([['2026-12-26', 150]]);
  expect(replay('2026-12-27T02:00:00', 'coached')).toEqual([['2026-12-26', 150]]);
  expect(replay('2026-12-26T03:00:00', 'ordinary')).toEqual([['2026-12-26', 90]]);
  expect(replay('2026-12-27T05:00:00', 'ordinary')).toEqual([['2026-12-26', 150]]);
  const midday = manualEntry([], [], 'squat', 90, '2026-01-02T16:00:00', 'b');
  expect(records([{ ...w, coached: true }], catalog, [midday], 'squat').current).toBe(90);
});

test('a manual PR during a workout cannot retroactively award or erase an earlier PR', () => {
  const earlier = manualEntry([], [], 'squat', 180, '2026-01-02T06:00:00Z', 'a');
  const later = manualEntry([], [], 'squat', 200, '2026-01-02T08:25:00Z', 'b');
  expect(brokenPR(w.exercises[0], [], catalog, [earlier, later], w)).toBe(true);
  expect(
    brokenPR(
      w.exercises[0],
      [],
      catalog,
      [
        { ...earlier, weight_kg: 200 },
        { ...later, weight_kg: 150 },
      ],
      w,
    ),
  ).toBe(false);
});
test('sumo and bar positions share the lift PR, other variants stay out', () => {
  const lift = (family: string, competition_stance: string | null, is_competition_lift: boolean) =>
    competitionFamily({ ...squat, main_lift_family: family, competition_stance, is_competition_lift } as Exercise);
  expect(lift('deadlift', 'sumo', true)).toBe('deadlift');
  expect(lift('deadlift', 'conventional', true)).toBe('deadlift');
  expect(lift('squat', 'high_bar', false)).toBe('squat');
  expect(lift('squat', 'low_bar', false)).toBe('squat');
  expect(lift('squat', null, false)).toBeNull();
});
test('a sumo pull is only a PR when it beats the deadlift record across stances', () => {
  const pull = (exercise_id: string, weight_kg: number, completed_at: string) =>
    ({ exercise_id, note: null, sets: [{ ...w.exercises[0].sets[1], weight_kg, reps: 1, completed_at }] });
  const conventional = { ...squat, id: 'con', main_lift_family: 'deadlift', competition_stance: 'conventional' } as Exercise;
  const lifts = { con: conventional, sumo: { ...conventional, id: 'sumo', competition_stance: 'sumo' } as Exercise };
  const before = { ...w, id: 'before', workout_date: '2026-01-01', exercises: [pull('con', 200, '2026-01-01T09:00:00Z')] };
  const award = (sumo: number, others: typeof before[], first = 150) => {
    const now = { ...w, workout_date: '2026-01-02',
      exercises: [pull('con', first, '2026-01-02T09:00:00Z'), pull('sumo', sumo, '2026-01-02T10:00:00Z')] };
    return brokenPR(now.exercises[1], others, lifts, [], now);
  };
  expect(award(185, [before])).toBe(false);
  expect(award(205, [before])).toBe(true);
  expect(award(205, [before], 210)).toBe(false);
  expect(award(205, [])).toBe(false);
  const both = (first: number, second: number, at = '2026-01-02T09:00:00Z', entries: Parameters<typeof brokenPR>[3] = []) => {
    const now = { ...w, workout_date: '2026-01-02', exercises: [pull('con', first, '2026-01-02T09:00:00Z'), pull('sumo', second, at)] };
    return now.exercises.map(move => brokenPR(move, [before], lifts, entries, now));
  };
  // "Finish all" ticks both at once, and a backfill lands every set at the end of its day.
  expect(both(205, 205)).toEqual([true, false]);
  expect(both(205, 210)).toEqual([true, true]);
  // Backfilled sets share the end of their day, so the real tick decides, not the page.
  const reversed = { ...w, workout_date: '2026-01-02',
    exercises: [pull('con', 205, '2026-01-05T09:01:00Z'), pull('sumo', 205, '2026-01-05T09:00:00Z')] };
  expect(reversed.exercises.map(move => brokenPR(move, [before], lifts, [], reversed))).toEqual([false, true]);
  const lowered = { id: 'low', lift: 'deadlift' as const, entry_date: '2026-01-02', weight_kg: 180, recorded_at: '2026-01-02T09:30:00Z' };
  expect(both(195, 190, '2026-01-02T10:00:00Z', [lowered])).toEqual([false, true]);
  expect(records([before], lifts, [], 'deadlift').current).toBe(200);
});
test('jump rejection follows actual completion time even for reversed backfill sets clamped to day end', () => {
  const row = { ...w.exercises[0].sets[1], rpe: 10 };
  const sets = [
    { ...row, weight_kg: 150, completed_at: '2026-01-05T12:00:00Z' },
    { ...row, weight_kg: 100, completed_at: '2026-01-05T11:00:00Z' },
  ];
  expect(estimates([{ ...w, backfilled: true, exercises: [{ ...w.exercises[0], sets }] }], catalog).squat).toEqual([
    ['2026-01-02', 100],
  ]);
});
