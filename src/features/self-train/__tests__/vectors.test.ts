import { expect, test, beforeAll, afterAll } from '@jest/globals';
import vectors from '../../../../specs/140-self-train/vectors.json';
import { setLocaleOverride } from '@/i18n';
import {
  autoName,
  setSummary,
  replay,
  estimate,
  rolling,
  totals,
  minutes,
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
  expect(totals(sets.map((s) => ({ is_warmup: s.warmup, weight_kg: s.w, reps: s.r })))).toMatchObject(expected);
});
test.each(vectors.duration)('$name', (row) => expect(minutes(row)).toBe(row.minutes));
test.each(vectors.autoFinish)('$name', (row) =>
  expect(expired(row.start, row.lastTick, new Date(row.now))).toBe(row.finish),
);
test.each(vectors.workoutDate)('date %s', (at, date) => expect(workoutDate(new Date(at))).toBe(date));
test.each(vectors.weekStreak)('streak $weeks', (row) => expect(weekStreak(row.dates, row.today)).toBe(row.weeks));
