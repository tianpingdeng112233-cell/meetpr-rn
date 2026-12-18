import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { buildDemoSeed } from '../seed';
import { recommendedDate, currentWeekDays } from '@/domain/plan/sequence';
import { buildGrowthCurves, growthSnapshot, buildTotalSeries } from '@/features/history/model';
import type { LiftFamily } from '@/domain/e1rm';
import { setLocaleOverride } from '@/i18n';
import exerciseCatalog from '@/i18n/generated/exercise-names-zh-Hant.json';

describe('offline demo language', () => {
  const originalFlag = process.env.EXPO_PUBLIC_DEMO_MODE;
  beforeEach(() => {
    process.env.EXPO_PUBLIC_DEMO_MODE = '1';
  });
  afterEach(() => {
    setLocaleOverride(null);
    if (originalFlag === undefined) delete process.env.EXPO_PUBLIC_DEMO_MODE;
    else process.env.EXPO_PUBLIC_DEMO_MODE = originalFlag;
  });

  test.each(['zh', 'zh-Hant'] as const)('%s uses Chinese samples for the athlete, both plans and the coach timeline', locale => {
    setLocaleOverride(locale);
    const seed = buildDemoSeed('2026-12-17');
    const names = new Map(seed.exercises.map(exercise => [exercise.id, exercise.name]));
    expect([...names.values()]).toEqual([
      '深蹲', '卧推', '硬拉', '暂停深蹲', '窄握卧推', '传统暂停硬拉',
      '腿举', '坐姿划船', '引体向上', '腿弯举', '绳索三头下压', '平板支撑',
    ]);
    for (const name of names.values()) expect(exerciseCatalog).toHaveProperty(name);
    expect([seed.plan.name, seed.upcoming.name]).toEqual(['力量周期', '下一轮力量周期']);
    for (const plan of [seed.plan, seed.upcoming]) {
      for (const exercise of plan.days.flatMap(day => day.exercises)) {
        expect(names.get(exercise.exercise_id)).toMatch(/\p{Script=Han}/u);
        if (exercise.notes) expect(exercise.notes).toMatch(/\p{Script=Han}/u);
      }
    }
    expect(seed.user.name).toBe('小林');
    expect(seed.profile.injury_notes).toBe('大重量深蹲后左膝有点酸，热身会多做几组。');
    expect(seed.profile.note_to_coach).toBe('比赛前想把深蹲练稳，麻烦帮我看看起底。');
    expect(seed.coach.name).toBe('陈教练');
    expect(seed.binding.coach_display_name).toBe('陈教练');
    expect(seed.conversation.other_party.display_name).toBe('陈教练');
    expect(seed.feedback[0].text).toBe('深蹲每次都蹲到位了，出杠就按这个节奏来。');
    expect(seed.messages[2].set_ref?.exercise_name).toBe('深蹲');
    expect(seed.messages[2].body).toContain('教练，今天深蹲就用这个重量吗？');
    expect(seed.conversation.last_message?.preview).toBe('热完身跟我说说感觉。');
    for (const { text } of seed.feedback) expect(text).toMatch(/\p{Script=Han}/u);
    for (const { body } of seed.messages) expect(body).toMatch(/\p{Script=Han}/u);
  });

  test('seeding again in English restores the original samples', () => {
    setLocaleOverride('zh');
    const chinese = buildDemoSeed('2026-12-17');
    setLocaleOverride('en');
    const seed = buildDemoSeed('2026-12-17');
    expect(seed.logs).toEqual(chinese.logs);
    expect(seed.bodyWeights).toEqual(chinese.bodyWeights);
    expect(seed.profile.competition_date).toBe(chinese.profile.competition_date);
    expect(seed.profile.target_weight_class).toBe(chinese.profile.target_weight_class);
    expect(seed.user).toMatchObject({ name: 'Alex Chen', email: 'alex@example.test' });
    expect(seed.coach).toMatchObject({ name: 'Sam Carter', email: 'sam@example.test' });
    expect([seed.plan.name, seed.upcoming.name]).toEqual(['Strength block', 'Next strength block']);
    expect(seed.exercises.map(exercise => exercise.name)).toEqual([
      'Squat', 'Bench Press', 'Deadlift', 'Paused Squat', 'Close-grip Bench Press', 'Paused Deadlift',
      'Leg Press', 'Cable Row', 'Pull-up', 'Leg Curl', 'Triceps Extension', 'Plank',
    ]);
    expect(seed.plan.days[0].exercises[0].notes).toBe('Brace before each rep. Keep your upper back tight throughout the set.');
    expect(seed.feedback[0].text).toBe('Your squat depth looks consistent. Keep the same setup.');
    expect(seed.messages[2].body).toBe('[训练计划] Squat 第1组/3 计划 145kg×5 (2026-12-17)\nShould I keep this weight for today’s squat?');
    expect(seed.conversation.last_message?.preview).toBe('Let me know how the warm-up feels.');
  });

  test('the non-demo unbound preview still receives the original fixture to translate itself', () => {
    delete process.env.EXPO_PUBLIC_DEMO_MODE;
    setLocaleOverride('zh');
    const seed = buildDemoSeed('2026-12-17');
    expect(seed.exercises[7].name).toBe('Cable Row');
    expect(seed.plan.name).toBe('Strength block');
  });
});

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
