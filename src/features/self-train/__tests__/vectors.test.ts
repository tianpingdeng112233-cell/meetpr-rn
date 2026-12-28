import { expect, test, beforeAll, afterAll } from '@jest/globals';
import { start, edit, finish, durationMinutes } from '../engine';
import vectors from '../../../../specs/140-self-train/vectors.json';
import { setLocaleOverride } from '@/i18n';
import {
  autoName,
  setSummary,
  replay,
  estimate,
  rolling,
  totals,
  expired,
  weekStreak,
  workoutDate,
} from '../calculations';

beforeAll(() => setLocaleOverride('zh'));
afterAll(() => setLocaleOverride());
test.each(vectors.autoName)('name $zh', ({ ids, zh }) => {
  expect(
    autoName(
      ids.map((id) => {
        const ex = vectors.exercises[id as keyof typeof vectors.exercises];
        return { main_lift_family: ex.family, muscle_groups: [ex.primary] };
      }),
    ),
  ).toBe(zh);
});
test.each(vectors.setSummary)('summary $zh', ({ sets, zh }) => {
  expect(setSummary(sets.map(([weight_kg, reps]) => ({ weight_kg, reps: reps! })))).toBe(zh);
});
test.each(vectors.pr)('$name', ({ events, points, current }) => {
  expect(replay(events)).toEqual({ points, current });
});
test.each(vectors.e1rmSet)('estimate $family $reps @$rpe', (row) => {
  const value = estimate(row);
  if (row.value === null) expect(value).toBeNull();
  else expect(value).toBeCloseTo(row.value, 2);
});
test.each(vectors.e1rmDay.expect)('rolling $date', (row) => {
  expect(rolling(vectors.e1rmDay.points, row.date)).toEqual(row);
});
test('volume counts failures, not warm-ups', () => {
  const { sets, ...expected } = vectors.volume;
  expect(totals(sets.map((s) => ({ is_warmup: s.warmup, weight_kg: s.w, reps: s.r })))).toMatchObject(
    expected,
  );
});
test.each(vectors.duration)('S4 duration $name', (row) => {
  const w = start('duration', ['lift'], row.start * 1000, []);
  w.paused_seconds = row.paused;
  w.exercises[0].sets[0].reps = 1;
  const tick = edit(w, { type: 'check', i: 0, j: 0, seconds: null }, row.lastTick * 1000);
  const result = finish(tick, row.finish * 1000);
  if (!('workout' in result)) throw Error('Missing workout');
  expect(durationMinutes(result.workout)).toBe(row.minutes);
});
test.each(vectors.autoFinish)('$name', (row) =>
  expect(expired(row.start, row.lastTick, new Date(row.now))).toBe(row.finish),
);
test.each(vectors.workoutDate)('date %s', (at, date) => expect(workoutDate(new Date(at))).toBe(date));
test.each(vectors.weekStreak)('streak $weeks', (row) =>
  expect(weekStreak(row.dates, row.today)).toBe(row.weeks),
);

test('English automatic name joins families with an ampersand', () => {
  setLocaleOverride('en');
  expect(
    autoName(['squat', 'bench'].map((main_lift_family) => ({ main_lift_family, muscle_groups: null }))),
  ).toBe('Squat & Bench Day');
});
