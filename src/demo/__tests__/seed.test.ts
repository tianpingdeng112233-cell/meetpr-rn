import { expect, test } from '@jest/globals';
import { buildDemoSeed } from '../seed';
import { recommendedDate, currentWeekDays } from '@/domain/plan/sequence';
import { buildGrowthCurves, growthSnapshot, buildTotalSeries } from '@/features/history/model';
import { buildResolvedExerciseFamilies, replayE1RMHistoryPoints } from '@/features/history/summary-model';
import { suggestedWeightRange } from '@/domain/e1rm/suggested-weight-range';
import type { LiftFamily } from '@/domain/e1rm';

const dates = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11', '2026-01-31', '2026-12-31'];
test.each(dates)('S2 rework 2: %s uses 2.5 kg steps for all prescribed and recorded weights', today => {
  const { plan, logs } = buildDemoSeed(today);
  const weights = [
    ...plan.days.flatMap(day => day.exercises.flatMap(exercise => exercise.sets.map(set => set.target_weight))),
    ...logs.map(log => log.weight_kg),
  ];
  const nonzeroWeights = weights.filter(weight => weight != null && Number(weight) !== 0).map(Number);
  expect(nonzeroWeights.length).toBeGreaterThan(0);
  expect(nonzeroWeights.filter(weight => weight % 2.5 !== 0)).toEqual([]);
});

test.each(dates)('S2: %s has one untouched workout today in week four and rising history', today => {
  const seed = buildDemoSeed(today);
  const { plan, logs } = seed;
  expect(plan.plan_weeks).toBe(6);
  expect(plan.days).toHaveLength(24);
  expect(currentWeekDays(plan.days).map(day => day.week_number)).toEqual([4, 4, 4, 4]);
  const current = plan.days.filter(day => recommendedDate(plan, day) === today);
  expect(current).toHaveLength(1);
  expect(current[0].completed_at).toBeNull();
  expect(logs.filter(log => log.logged_date >= today)).toEqual([]);
  for (const day of plan.days) {
    const past = recommendedDate(plan, day) < today;
    expect(Boolean(day.completed_at)).toBe(past);
    for (const exercise of day.exercises) {
      const recorded = logs.filter(log => log.plan_exercise_id === exercise.id && log.completed);
      expect(recorded).toHaveLength(past ? exercise.sets.length : 0);
    }
  }
  expect(current[0].exercises[0].exercise_id).toBe(seed.exercises[0].id);
  expect(current[0].exercises[0].notes?.split('.').filter(Boolean)).toHaveLength(2);
  const accessories = current[0].exercises.filter(exercise => !exercise.is_main_lift);
  expect(accessories.some(exercise => exercise.notes)).toBe(true);
  expect(accessories.map(exercise => exercise.sets[0].load_mode)).toEqual(['fixed_weight', 'rpe', 'rir']);
  expect(accessories[2].sets.every(set => set.coach_note === '自重')).toBe(true);
  for (const exercise of accessories) {
    const lastWeek = plan.days.find(day => day.week_number === 3 && day.day_of_week === current[0].day_of_week)!;
    const previous = lastWeek.exercises.find(item => item.exercise_id === exercise.exercise_id)!;
    expect(logs.some(log => log.plan_exercise_id === previous.id)).toBe(true);
  }
  const families = new Map(seed.exercises.filter(e => e.is_competition_lift).map(e => [e.id, e.main_lift_family as LiftFamily]));
  const curves = buildGrowthCurves(logs, families, new Date(`${today}T12:00:00`));
  for (const family of ['squat', 'bench', 'deadlift'] as const) {
    const points = curves[family].series.rawEligible;
    expect(new Set(points.map(point => point.date.toISOString().slice(0, 10))).size).toBeGreaterThanOrEqual(6);
    const snapshot = growthSnapshot(curves[family], 'all', new Date(`${today}T12:00:00`));
    expect(snapshot.samples.length).toBeGreaterThanOrEqual(6);
    const curve = snapshot.samples;
    expect(curve.at(-1)!.valueKg).toBeGreaterThan(curve[0].valueKg);
    const changes = curve.slice(1).map((point, index) => point.valueKg - curve[index].valueKg);
    const pauses = changes.filter(change => change <= 0);
    expect(pauses.length).toBeGreaterThanOrEqual(1);
    expect(pauses.length).toBeLessThanOrEqual(2);
    for (let index = 1; index < curve.length; index++) {
      expect(curve[index].valueKg).toBeGreaterThanOrEqual(curve[index - 1].valueKg * 0.95);
    }
  }
  expect(buildTotalSeries(curves, new Date(`${today}T12:00:00`)).length).toBeGreaterThanOrEqual(6);
  const ids = [seed.user.id, seed.coach.id, plan.id, seed.binding.id, seed.conversation.id,
    ...seed.exercises.map(e => e.id), ...seed.feedback.map(f => f.id), ...seed.messages.map(m => m.id), ...logs.map(l => l.id),
    ...plan.days.flatMap(d => [d.id, ...d.exercises.flatMap(e => [e.id, ...e.sets.map(s => s.id)])])];
  expect(new Set(ids).size).toBe(ids.length);
  expect(buildDemoSeed(today)).toEqual(seed);
});

test('rework 1: recorded effort varies by session and set, including half steps within 6.5–9', () => {
  const seed = buildDemoSeed('2026-10-10');
  const rpes = seed.logs.map(log => Number(log.rpe));
  expect(new Set(rpes)).toEqual(new Set([6.5, 7, 7.5, 8, 8.5, 9]));
  for (const exercise of seed.exercises.filter(item => item.is_competition_lift)) {
    for (let setIndex = 0; setIndex < 3; setIndex++) {
      const values = seed.logs.filter(log => log.exercise_id === exercise.id && log.set_index === setIndex).map(log => log.rpe);
      expect(new Set(values).size).toBeGreaterThan(1);
    }
  }
});

test('rework 1: a few completed accessory sets fall one or two reps short of the prescription', () => {
  const seed = buildDemoSeed('2026-10-10');
  const accessories = seed.plan.days.flatMap(day => day.exercises).filter(exercise => !exercise.is_main_lift);
  const deficits = accessories.flatMap(exercise => seed.logs.filter(log => log.plan_exercise_id === exercise.id).map(log => {
    expect(log.completed).toBe(true);
    return exercise.sets[log.set_index].target_reps - log.reps;
  }));
  expect(new Set(deficits)).toEqual(new Set([0, 1, 2]));
  expect(deficits.filter(value => value > 0).length).toBeLessThan(deficits.length / 2);
});

test('133 demo flag gives today two registered ranges, a fixed squat and a bench variation', () => {
  const flag = process.env.EXPO_PUBLIC_DEMO_RPE_RANGE;
  const today = '2026-12-24';
  try {
    delete process.env.EXPO_PUBLIC_DEMO_RPE_RANGE;
    const original = buildDemoSeed(today);
    process.env.EXPO_PUBLIC_DEMO_RPE_RANGE = '0';
    expect(buildDemoSeed(today)).toEqual(original);
    process.env.EXPO_PUBLIC_DEMO_RPE_RANGE = '1';
    const { plan, profile, exercises, logs } = buildDemoSeed(today);
    const day = plan.days.find(item => !item.completed_at)!;
    expect(recommendedDate(plan, day)).toBe(today);
    expect(profile).toMatchObject({ bench_1rm_kg: '133.3', deadlift_1rm_kg: '212', deadlift_style: 'conventional' });
    const catalog = new Map(exercises.map(item => [item.id, item]));
    const families = buildResolvedExerciseFamilies(catalog, profile);
    expect(day.exercises.map(row => catalog.get(row.exercise_id)?.name)).toEqual(['竞技卧推', '传统硬拉', '竞技深蹲', '暂停卧推']);
    const targets = [
      { load_mode: 'rpe', target_reps: 3, target_rpe: '8', target_weight: null },
      { load_mode: 'rpe_range', target_reps: 3, target_rpe: null, rpe_low: '7', rpe_high: '8', target_weight: null },
      { load_mode: 'fixed_weight', target_reps: 5, target_rpe: '8', target_weight: '140' },
      { load_mode: 'rpe', target_reps: 5, target_rpe: '7', target_weight: null },
    ];
    const expected = [{ low: 112.5, high: 117.5 }, { low: 172.5, high: 187.5 }, null, null];
    day.exercises.forEach((row, index) => {
      const family = families.get(row.exercise_id) ?? null;
      const suggest = suggestedWeightRange({
        family, daySets: [], history: family ? replayE1RMHistoryPoints(logs, families, family) : [],
        registeredKg: family ? Number(profile[`${family}_1rm_kg`]) : null, now: new Date(today), unit: 'kg',
      });
      expect(row.sets).toHaveLength(index === 0 ? 4 : 3);
      row.sets.forEach((set, i) => {
        expect(set).toMatchObject({ ...targets[index], set_number: i + 1, plan_exercise_id: row.id });
        expect(suggest(set)).toEqual(expected[index]);
      });
    });
  } finally {
    if (flag === undefined) delete process.env.EXPO_PUBLIC_DEMO_RPE_RANGE;
    else process.env.EXPO_PUBLIC_DEMO_RPE_RANGE = flag;
  }
});
