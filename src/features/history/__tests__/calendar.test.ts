import { expect, test } from '@jest/globals';
import type { SetLog } from '@/api/domains';
import { day, plan, set } from '@/domain/plan/test-fixtures';
import { importedBaselineFixture } from '../fixtures/imported-baseline';
import { buildCalendar } from '../calendar/calendar-model';

const exercise = (id: string) => ({
  id, plan_day_id: id, exercise_id: 'squat', sort_order: 1, is_main_lift: true, notes: null,
  sets: [set({ target_value: '90' }), set({ id: 'second', set_number: 2, target_value: '90' })],
});
const log = (patch: Partial<SetLog> = {}): SetLog => ({
  id: 'log', student_id: 'student', plan_exercise_id: 'original', exercise_id: 'squat',
  set_index: 0, weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false,
  adhoc: false, logged_date: '2026-09-09', logged_at: '2026-09-09T09:00:00Z', ...patch,
});
const names = new Map([['squat', 'Squat'], ['row', 'Row']]);
const cycle = plan([
  day('original', { completed_at: '2026-09-10T00:00:00Z', actual_completion_date: '2026-09-09', exercises: [exercise('original')] }),
  day('active', { day_of_week: 3, exercises: [exercise('active')] }),
  day('future', { week_number: 2, exercises: [exercise('future')] }),
]);

test('a moved workout keeps a link and shares the actual day with a second session, future plan remains visible', () => {
  const calendar = buildCalendar({ plans: [cycle], logs: [log(), log({ id: 'now', plan_exercise_id: 'active' })], exerciseNames: names }, '2026-09-09');

  expect(calendar.days.get('2026-09-07')?.moved.map(item => item.date)).toEqual(['2026-09-09']);
  expect(calendar.days.get('2026-09-07')?.sessions).toHaveLength(0);
  expect(calendar.days.get('2026-09-09')?.sessions.map(item => item.status)).toEqual(['active', 'complete']);
  expect(calendar.days.get('2026-09-14')?.sessions[0]).toMatchObject({ status: 'pending', code: 'W2D1', volume: 0, plannedVolume: 900 });
  expect(calendar.sessions).toHaveLength(3);
});

test('keeps original loads, extras, self-added and independent days, does not credit failed, warmup or auto-filled sets', () => {
  const logs = [
    log(), log({ id: 'fail', set_index: 1, failed: true, reps: 3 }),
    log({ id: 'extra', set_index: 2, weight_kg: '90', logged_at: '2026-09-09T09:35:00Z' }),
    log({ id: 'warm', is_warmup: true }), log({ id: 'fill', set_index: 3, assumed: true, filled_by: 'silent' }),
    log({ id: 'added', plan_day_id: 'original', plan_exercise_id: null, adhoc: true, exercise_id: 'row' }),
    log({ id: 'loose', plan_exercise_id: null, adhoc: true, logged_date: '2026-09-01' }),
  ];
  const calendar = buildCalendar({ plans: [cycle], logs, exerciseNames: names }, '2026-09-09');
  const session = calendar.days.get('2026-09-09')!.sessions[0];
  expect(session).toMatchObject({ volume: 1450, completedSets: 3, minutes: 35 });
  expect(session.exercises[0].sets[0]).toMatchObject({ weight: '100', target: '90', status: 'complete' });
  expect(session.exercises[0].sets[1]).toMatchObject({ reps: '3/5', status: 'missed' });
  expect(session.exercises[0].sets[2].extra).toBe(true);
  expect(session.exercises[0].summary.map(item => item.reps)).toEqual(['3×5']);
  expect(session.exercises[1]).toMatchObject({ name: 'Row', added: true });
  expect(calendar.days.get('2026-09-01')!.sessions[0]).toMatchObject({ status: 'complete', volume: 500, minutes: null });
});

test('backfill noon placeholders and multi-date logs are not session timer evidence', () => {
  const body = { plans: [cycle], exerciseNames: names };
  for (const patch of [{ syntheticLoggedAt: true }, { logged_date: '2026-09-08' }]) {
    const logs = [log(), log({ ...patch, id: 'second', set_index: 1, logged_at: '2026-09-09T12:00:00Z' })];
    const result = buildCalendar({ ...body, logs }, '2026-09-09').days.get('2026-09-09')?.sessions[0];
    expect(result).toMatchObject({ volume: 1000, minutes: null });
  }
});

test('scheduled shifts replace the recommendation anchor, same exercise and index from unrelated days stay separate', () => {
  const shifted = plan([
    day('changed', { shifted_to_date: '2026-09-09', actual_completion_date: '2026-09-11', exercises: [exercise('changed')] }),
    day('pending', { day_of_week: 2, shifted_to_date: '2026-09-12', exercises: [exercise('pending')] }),
  ]);
  const model = buildCalendar({ plans: [shifted], logs: [], exerciseNames: names }, '2026-09-11');
  expect(model.days.has('2026-09-07')).toBe(false);
  expect(model.days.has('2026-09-08')).toBe(false);
  expect(model.days.get('2026-09-09')!.moved.map(item => item.date)).toEqual(['2026-09-11']);
  expect(model.days.get('2026-09-12')!.sessions[0]).toMatchObject({ status: 'pending', planned: '2026-09-12' });
  const records = ['first', 'second'].map(id => log({ id, plan_exercise_id: null, plan_day_id: id, adhoc: true }));
  const unbound = buildCalendar({ plans: [], logs: records, exerciseNames: names }, '2026-09-09');
  expect(unbound.sessions.map(item => item.volume)).toEqual([500, 500]);
  expect(unbound.sessions.map(item => item.exercises[0].sets[0].log?.id).sort()).toEqual(['first', 'second']);
});

test('a duplicate generated fill cannot override live work, planned warmups do not change duration and both original efforts survive', () => {
  const ex = exercise('original');
  ex.sets.push(set({ id: 'third', set_type: 'warmup', set_number: 3 }));
  const logs = [log({ actual_rir: 2, rpe: '7.50', coach_rpe: '10' }),
    log({ id: 'silent', filled_by: 'silent', logged_at: '2026-09-09T11:00:00Z' }),
    log({ id: 'warm', set_index: 2, logged_at: '2026-09-09T12:00:00Z' })];
  const item = buildCalendar({ plans: [plan([day('original', { exercises: [ex] })])], logs, exerciseNames: names }, '2026-09-09').sessions[0];
  expect(item).toMatchObject({ volume: 500, minutes: null, completedSets: 1, setCount: 2 });
  expect(item.exercises[0].sets[0]).toMatchObject({ effort: 'RIR 2', originalRpe: '7.5' });
  expect(item.exercises[0].sets[0].log?.id).toBe('log');
});

test('missing or malformed actual decimals stay unavailable and only real work can back an estimate', () => {
  const logs = [log(), log({ id: 'missing', set_index: 1, weight_kg: null }),
    log({ id: 'bad', set_index: 2, weight_kg: 'NaN', rpe: 'bad' }),
    log({ id: 'warmup', set_index: 3, is_warmup: true }),
    log({ id: 'fill', set_index: 4, filled_by: 'hold' }),
    log({ id: 'failed', set_index: 5, failed: true }),
  ];
  const model = buildCalendar({ plans: [], logs, exerciseNames: names }, '2026-09-09');
  const session = model.sessions[0];
  expect(session.volume).toBe(500);
  expect(session.exercises[0].sets[2]).toMatchObject({ weight: '—', effort: '—' });
  expect(JSON.stringify(session.exercises[0].summary)).not.toContain('NaN');
  expect([...model.excludedEstimateLogs].sort()).toEqual(['bad', 'failed', 'fill', 'missing', 'warmup']);
});

test('assumed history retains imported weights and estimates but does not contribute artificial time or capacity', () => {
  const fixture = importedBaselineFixture();
  const logs = fixture.logs.slice(0, 5).map(row => ({ ...row, filled_by: null, plan_day_id: null }));
  const fill = { ...logs[0], id: 'auto', set_index: 5, filled_by: 'hold' as const };
  const model = buildCalendar({ logs: [...logs, fill], plans: [], exerciseNames: names }, '2026-07-10');
  const session = model.sessions[0];
  expect(session).toMatchObject({ status: 'complete', completedSets: 0, volume: 0, minutes: null, firstTime: undefined, lastTime: undefined });
  expect(session.exercises[0].sets.slice(0, 5).map(row => [row.weight, row.reps, row.status])).toEqual(
    ['130', '130', '115', '115', '130'].map(weight => [weight, '5', 'imported']));
  expect(session.exercises[0].sets[5].status).toBe('filled');
  expect(session.exercises[0].summary).toEqual([{ reps: '5×5', weight: '130×2 / 115×2 / 130' }]);
  expect([...model.excludedEstimateLogs]).toEqual(['auto']);
});

test('without plan snapshots a scheduled set cannot identify its day owner, so the date has one complete record', () => {
  const first = 'morning', second = 'evening';
  const planned = [first, second].map(id => log({ id, plan_day_id: null, plan_exercise_id: id }));
  const added = [first, second].map(id => log({ id: id + '-added', plan_day_id: id, plan_exercise_id: null,
    exercise_id: 'row', set_index: 0, adhoc: true }));
  const logs = [added[0], planned[0], planned[1], added[1]];
  const date = '2026-09-09';
  const unbound = buildCalendar({ plans: [], logs, exerciseNames: names }, date);
  expect(unbound.sessions).toHaveLength(1);
  expect(unbound.sessions[0]).toMatchObject({ date, code: '', volume: 2000, completedSets: 4 });
  expect(unbound.sessions[0].exercises).toHaveLength(4);
  const sets = unbound.sessions[0].exercises.flatMap(exercise => exercise.sets);
  expect(sets.map(row => row.log?.id).sort()).toEqual(logs.map(row => row.id).sort());
  expect(new Set(sets.map(row => row.stableId)).size).toBe(4);

  const plans = [plan([first, second].map(id => day(id, { actual_completion_date: date, exercises: [exercise(id)] })))];
  const bound = buildCalendar({ plans, logs, exerciseNames: names }, date);
  expect(bound.sessions.map(item => item.volume)).toEqual([1000, 1000]);
  for (const session of bound.sessions) {
    expect(session.exercises.flatMap(item => item.sets.flatMap(row => row.log?.id ?? [])))
      .toEqual([session.id, session.id + '-added']);
  }
});

test('deleted exercise owners with colliding set indices preserve the original record and camera IDs', () => {
  const logs = ['orphan1', 'orphan2'].map(id => log({ id, plan_day_id: null, plan_exercise_id: null, adhoc: false }));
  const session = buildCalendar({ plans: [], logs, exerciseNames: names }, logs[0].logged_date).sessions[0];
  const sets = session.exercises.flatMap(item => item.sets);
  expect(sets.map(item => item.log?.id)).toEqual(['orphan1', 'orphan2']);
  expect(new Set(sets.map(item => item.stableId)).size).toBe(2);
});

test('mixed imported and actual sets count only completed actual work, with no time derived from inferred entries', () => {
  const logs = importedBaselineFixture().logs.slice(0, 5);
  logs[0] = { ...logs[0], assumed: false, logged_at: '2026-07-10T09:00:00Z' };
  const session = buildCalendar({ plans: [], logs, exerciseNames: names }, '2026-07-10').sessions[0];
  expect(session).toMatchObject({ completedSets: 1, setCount: 5, volume: 650, minutes: null });
  expect(session.exercises[0].sets.map(row => row.status)).toEqual(['complete', 'imported', 'imported', 'imported', 'imported']);
});

test('141 snapshot wins, former coach numbers split a date and include matching added rows', () => {
  const old = { plan_week_number: 7, plan_day_number: 3, plan_exercise_id: 'old' };
  const calendar = buildCalendar({ plans: [plan([cycle.days[0]])], exerciseNames: names, logs: [
    log({ ...old, plan_exercise_id: 'original' }), log({ ...old, id: 'other' }),
    log({ ...old, id: 'added', plan_exercise_id: null, plan_day_id: 'past', exercise_id: 'row', adhoc: true }),
    log({ ...old, plan_day_number: 4, id: 'next' }), log({ id: 'legacy', plan_exercise_id: null }),
  ] }, '2026-12-27');
  const sessions = calendar.days.get('2026-09-09')!.sessions;
  expect(sessions.map(item => item.code)).toEqual(['W1D1', 'W7D3', 'W7D4', '']);
  expect(sessions[1].exercises.map(ex => [ex.added, ex.notes])).toEqual([[false, []], [true, []]]);
  expect(sessions.map(item => item.volume)).toEqual([500, 1000, 500, 500]);
});

test('fix1 same-date W1D1 sessions split by plan_session_id and keep their own added sets', () => {
  const numbered = { plan_week_number: 1, plan_day_number: 1 };
  const logs = [
    log({ ...numbered, plan_session_id: 'first' }),
    log({ ...numbered, id: 'second', plan_session_id: 'second', plan_exercise_id: 'other' }),
    log({ id: 'added', plan_session_id: 'first', plan_exercise_id: null, exercise_id: 'row', adhoc: true }),
    log({ ...numbered, id: 'legacy', plan_session_id: null }),
    log({ ...numbered, id: 'later', plan_session_id: 'second', logged_date: '2026-09-10' }),
  ];
  const model = buildCalendar({ plans: [], logs, exerciseNames: names }, '2026-09-09');
  expect(model.sessions.map(s => [s.date, s.code, s.exercises.flatMap(e => e.sets.map(row => row.log?.id))])).toEqual([
    ['2026-09-09', 'W1D1', ['log', 'added']], ['2026-09-09', 'W1D1', ['second']],
    ['2026-09-09', 'W1D1', ['legacy']], ['2026-09-10', 'W1D1', ['later']],
  ]);
});
