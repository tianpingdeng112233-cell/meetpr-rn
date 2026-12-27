import { expect, test } from '@jest/globals';
import samples from '../../../../specs/140-self-train/contract-samples.json';
import {
  start,
  currentMove,
  edit,
  finish,
  foreground,
  durationMinutes,
  elapsed,
  reopen,
  checked,
  fromWire,
  toWire,
} from '../engine';
const previous = fromWire(samples.morning.response);
const now = Date.parse('2026-12-27T12:00:00');
const begin = () => start('id', [previous.exercises[0].exercise_id, 'new'], now, [previous]);
test('repeat keeps warm-ups, clears failures and RPE, sends only checked sets', () => {
  const w = begin();
  expect(w.exercises[0].sets.map((s) => [s.weight_kg, s.reps, s.rpe])).toEqual([
    [60, 5, null],
    [185.25, 1, null],
    [190, null, null],
  ]);
  expect(w.exercises[1].sets[0].reps).toBeNull();
  expect(toWire(w).exercises).toEqual([]);
  expect(toWire(previous)).toEqual(samples.morning.request);
});
test('pause, restart, resume on check, cancel trigger and edit checked to failure', () => {
  let w = edit(begin(), { type: 'check', i: 0, j: 0, seconds: 60 }, now);
  w = edit(w, { type: 'pause' }, now + 10000);
  w = JSON.parse(JSON.stringify(w));
  expect(elapsed(w, now + 90000)).toBe(10);
  w = edit(w, { type: 'resume' }, now + 90000);
  expect(w.rest?.end).toBe(now + 140000);
  w = edit(w, { type: 'check', i: 0, j: 0, seconds: 60 }, now + 91000);
  expect(w.rest).toBeNull();
  w = edit(w, { type: 'check', i: 0, j: 1, seconds: 60 }, now + 92000);
  w = edit(w, { type: 'set', i: 0, j: 1, values: { reps: 0 } }, now + 93000);
  expect(toWire(w).exercises[0].sets[0].failed).toBe(true);
});
test('fill skips warmups and checked rows, completion validates, keeps blank drafts on reopen', () => {
  let w = edit(begin(), { type: 'fill', field: 'reps', i: 0, j: 1, direction: -1 }, now);
  expect(w.exercises[0].sets[0].weight_kg).toBe(60);
  expect(finish(w, now)).toMatchObject({ missing: [0, 2] });
  w = edit(w, { type: 'fill', field: 'reps', i: 0, j: 1, direction: 1 }, now);
  const result = finish(w, now);
  if (!('workout' in result)) throw Error();
  expect(result.filled).toBe(2);
  expect(result.workout.exercises[0].sets.map((s) => s.is_warmup)).toEqual([true, false, false]);
  const again = reopen(result.workout, now + 3600000, result.draft);
  expect(again.exercises).toHaveLength(2);
  expect(elapsed(again, now + 3605000)).toBe(5);
});
test('backfill has no rest or duration, stale foreground drops empties and ends at last check', () => {
  const w = edit(
    start('id', ['a'], now, [], undefined, '2026-12-10'),
    { type: 'set', i: 0, j: 0, values: { reps: 1 } },
    now,
  );
  expect(edit(w, { type: 'check', i: 0, j: 0, seconds: 30 }, now).rest).toBeNull();
  expect(foreground(begin(), now + 86400000)).toBeNull();
  const done = foreground(edit(begin(), { type: 'check', i: 0, j: 0, seconds: 60 }, now), now + 86400000)!;
  expect(checked(done)).toHaveLength(1);
  expect(durationMinutes(done)).toBe(1);
  expect(durationMinutes({ ...done, backfilled: true })).toBeNull();
  expect(durationMinutes({ ...done, coached: true })).toBeNull();
  expect(done.ended_at).toBe(new Date(now).toISOString());
});

test('S4 production duration uses the last tick when end was omitted', () => {
  const w = edit(begin(), { type: 'check', i: 0, j: 0, seconds: null }, now + 1200000);
  expect(durationMinutes({ ...w, finished_at: new Date(now + 3600000).toISOString() })).toBe(20);
});

test('P8 undoing a later tick uses the pause count at the remaining tick', () => {
  const tick = { type: 'check', i: 0, j: 1, seconds: null } as const;
  let w = edit(begin(), { ...tick, j: 0 }, now + 20 * 60000);
  w = edit(w, { type: 'pause' }, now + 21 * 60000);
  w = edit(w, tick, now + 52 * 60000);
  w = edit(w, tick, now + 53 * 60000);
  expect(durationMinutes(foreground(w, now + 86400000)!)).toBe(20);
});

test('P22 editing prefilled weight does not mark reps as edited', () => {
  const row = edit(begin(), { type: 'set', i: 0, j: 1, values: { weight_kg: 200 } }, now).exercises[0]
    .sets[1];
  expect(row.edited).toEqual({ weight_kg: true });
});

test('P8 wire resume never deducts the gap from a previous tick on finish or foreground', () => {
  const wire = samples.evening.response;
  const end = now + 20 * 60000;
  const stamp = new Date(end).toISOString();
  const remote = fromWire({
    ...wire,
    started_at: new Date(now).toISOString(),
    ended_at: stamp,
    finished_at: stamp,
    paused_seconds: 120,
    exercises: wire.exercises.map((e) => ({
      ...e,
      sets: e.sets.map((s) => ({ ...s, completed_at: stamp })),
    })),
  });
  const resumed = reopen(remote, end + 7200000);
  const done = finish(resumed, end + 7200000);
  if (!('workout' in done)) throw Error();
  expect(durationMinutes(done.workout)).toBe(18);
  expect(durationMinutes(foreground(resumed, now + 86400000)!)).toBe(18);
  expect(elapsed(resumed, end + 7200000)).toBe(1080);
});

test('P32 checking a prefilled first move leaves that card expanded', () => {
  const w = start('id', ['one', 'two'], now, []);
  w.exercises[0].sets[0].reps = 5;
  const checked = edit(w, { type: 'check', i: 0, j: 0, seconds: null }, now);
  expect(currentMove(checked)?.exercise_id).toBe('one');
});
