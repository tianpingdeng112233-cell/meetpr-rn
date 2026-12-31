import { test, expect } from '@jest/globals';
import {
  workoutDayState,
  canWriteTrainingDay,
  canUndoCompletion,
  weekDayOrdinals,
  dayCode,
  completedToday,
  cursorDay,
  currentWeekDays,
  dayAfter,
  progressSegments,
  recommendedDate,
  selectCurrentPlan,
  sequenceDays,
  planLogRange,
} from '../sequence';
import { day, plan } from '../test-fixtures';

const done = '2026-09-05T12:00:00Z';
test('orders by week, weekday, sort order and id, without mutating input', () => {
  const days = [
    day('z', { week_number: 2 }),
    day('b'),
    day('a'),
    day('c', { sort_order: 1 }),
    day('d', { day_of_week: 2 }),
  ];
  expect(sequenceDays(days).map((d) => d.id)).toEqual([
    'a',
    'b',
    'c',
    'd',
    'z',
  ]);
  expect(days[0].id).toBe('z');
});
test('cursor is first uncompleted, advances across weeks, and all complete has no cursor', () => {
  const days = [
    day('a', { completed_at: done }),
    day('b', { week_number: 2 }),
    day('c', { week_number: 2, day_of_week: 2 }),
  ];
  expect(cursorDay(days)?.id).toBe('b');
  expect(currentWeekDays(days).map((d) => d.id)).toEqual(['b', 'c']);
  expect(cursorDay(days.map((d) => ({ ...d, completed_at: done })))).toBeNull();
  expect(cursorDay([])).toBeNull();
  expect(dayAfter(days, 'a')?.id).toBe('b');
  expect(dayAfter(days, 'c')).toBeNull();
});
test('progress is completion-led with done/current/upcoming segments', () => {
  expect(
    progressSegments([
      day('a', { completed_at: done }),
      day('b'),
      day('c'),
    ]).map((s) => s.state),
  ).toEqual(['done', 'current', 'upcoming']);
});
test('completedToday uses device wall-clock 04:00 and the last sequence completion', () => {
  const yesterday = new Date(2026, 8, 4, 20).toISOString();
  const boundary = new Date(2026, 8, 5, 4).toISOString();
  const days = [
    day('a', { completed_at: yesterday }),
    day('b', { completed_at: boundary }),
  ];
  expect(completedToday(days, new Date(2026, 8, 5, 3, 59))?.id).toBe('a');
  expect(completedToday(days, new Date(2026, 8, 5, 4))?.id).toBe('b');
  expect(
    completedToday(
      [day('a', { completed_at: yesterday })],
      new Date(2026, 8, 5, 4),
    ),
  ).toBeNull();
});
test.each([
  [null, '2026-09-07'],
  [1, '2026-09-07'],
  [4, '2026-09-10'],
] as [number | null, string][])(
  'recommended date anchors D1 at weekday %s',
  (anchor, expected) => {
    expect(
      recommendedDate(
        plan([], { anchor_weekday: anchor }),
        day('a'),
      ),
    ).toBe(expected);
  },
);
test('recommended dates advance by week/day and logs cover the full cycle padded one day', () => {
  const p = plan([day('a'), day('b', { week_number: 2, day_of_week: 3 })]);
  expect(recommendedDate(p, p.days[1])).toBe('2026-09-16');
  expect(planLogRange(p, new Date(2026, 8, 7, 12))).toEqual({
    from: '2026-09-01',
    to: '2026-09-17',
    scope: 'plan',
  });
});
test('selects published_at newest, breaking ties by created_at then id, ignoring calendar', () => {
  const a = plan([], { id: 'a', published_at: '2026-09-03T00:00:00Z' });
  const b = plan([], {
    id: 'b',
    published_at: '2026-09-02T00:00:00Z',
    created_at: '2026-09-04T00:00:00Z',
  });
  expect(selectCurrentPlan([b, a])?.id).toBe('a');
  expect(
    selectCurrentPlan([
      a,
      { ...a, id: 'c', created_at: '2026-09-04T00:00:00Z' },
    ])?.id,
  ).toBe('c');
  expect(selectCurrentPlan([a, { ...a, id: 'z' }])?.id).toBe('z');
  expect(selectCurrentPlan([{ ...a, status: 'draft' }])).toBeNull();
});
test('unsettled weeks are trainable and only latest completion within the undo window can undo', () => {
  const now = new Date(2026, 8, 5, 12);
  const days = [
    day('a', { completed_at: now.toISOString() }),
    day('b', { completed_at: now.toISOString() }),
    day('c'),
    day('d', { week_number: 2 }),
  ];
  expect(workoutDayState(days, days[0], now)).toEqual({
    kind: 'completed',
    canUndo: false,
  });
  expect(workoutDayState(days, days[1], now)).toEqual({
    kind: 'completed',
    canUndo: true,
  });
  expect(workoutDayState(days, days[2], now)).toEqual({ kind: 'current' });
  expect(workoutDayState(days, days[3], now)).toEqual({ kind: 'current' });
});
test('published instants with different UTC offsets are compared as instants', () => {
  expect(
    selectCurrentPlan([
      plan([], { id: 'a', published_at: '2026-09-05T11:00:00+02:00' }),
      plan([], { id: 'b', published_at: '2026-09-05T10:00:00Z' }),
    ])?.id,
  ).toBe('b');
});
test('progress segments show only the cursor week after crossing a week boundary', () => {
  expect(
    progressSegments([
      day('a', { completed_at: done }),
      day('b', { week_number: 2 }),
      day('c', { week_number: 2, day_of_week: 2 }),
    ]).map((segment) => [segment.day.id, segment.state]),
  ).toEqual([
    ['b', 'current'],
    ['c', 'upcoming'],
  ]);
});

test('coach shifts change recommendation without moving the cursor and log windows retain backfills and late training', () => {
  const p = plan([day('a', { shifted_to_date: '2026-09-10' }), day('b', { day_of_week: 2 })]);
  expect(recommendedDate(p, p.days[0])).toBe('2026-09-10');
  expect(cursorDay(p.days)?.id).toBe('a');
  expect(planLogRange(p, new Date(2026, 8, 21, 12))).toEqual({ from: '2026-09-01', to: '2026-09-22', scope: 'plan' });
});

test('weekly labels count completed training days, not weekday slots, and reorder after insertion', () => {
  const days = [day('sun', { day_of_week: 7 }), day('tue', { day_of_week: 2, completed_at: done }), day('sat', { day_of_week: 6 }), day('thu', { day_of_week: 4 })];
  expect([...weekDayOrdinals(days)]).toEqual([['tue', 1], ['thu', 2], ['sat', 3], ['sun', 4]]);
  expect(days.map(d => dayCode(d, days))).toEqual(['W1D4', 'W1D1', 'W1D3', 'W1D2']);
  const expanded = [...days, day('mon')];
  expect(days.map(d => dayCode(d, expanded))).toEqual(['W1D5', 'W1D2', 'W1D4', 'W1D3']);
  expect(weekDayOrdinals([]).size).toBe(0);
  expect([...weekDayOrdinals([days[1], days[1], days[3]])]).toEqual([['tue', 1], ['thu', 2]]);
});


test('every unsettled day is writable regardless of week; settled days and unpublished plans are not', () => {
  const days = [day('past', { completed_at: done }), day('d2', { week_number: 2 }), day('d4', { week_number: 2, day_of_week: 4 }), day('next', { week_number: 3 })];
  expect(workoutDayState(days, days[2])).toEqual({ kind: 'current' });
  expect(days.map(d => canWriteTrainingDay(plan(days), d.id))).toEqual([false, true, true, true]);
  for (const status of ['draft', 'paused', 'completed'] as const) {
    expect(canWriteTrainingDay(plan(days, { status }), 'd4')).toBe(false);
    expect(canWriteTrainingDay(plan(days, { status }), 'next')).toBe(false);
  }
  expect(canWriteTrainingDay(plan(days), 'missing')).toBe(false);
});

test('out-of-order completion can only undo the latest actual completion', () => {
  const now = new Date(2026, 9, 14, 20);
  const days = [day('d2', { completed_at: new Date(2026, 9, 14, 19).toISOString() }), day('d4', { day_of_week: 4, completed_at: new Date(2026, 9, 14, 18).toISOString() })];
  expect(completedToday(days, now)?.id).toBe('d2');
  expect(canUndoCompletion(days, 'd2', now)).toBe(true);
  expect(canUndoCompletion(days, 'd4', now)).toBe(false);
});

test('latest completion from three days ago can undo without counting as completed today', () => {
  const now = new Date('2026-11-06T12:00:00Z');
  const days = [day('latest', { completed_at: '2026-11-03T12:00:00Z' })];
  expect(canUndoCompletion(days, 'latest', now)).toBe(true);
  expect(completedToday(days, now)).toBeNull();
});

test.each([
  ['same day', '2026-11-06T11:00:00Z', true],
  ['6 days 23 hours', '2026-10-30T13:00:00Z', true],
  ['one millisecond before 7 days', '2026-10-30T12:00:00.001Z', true],
  ['exactly 7 days', '2026-10-30T12:00:00Z', false],
  ['7 days and one minute', '2026-10-30T11:59:00Z', false],
  ['8 days', '2026-10-29T12:00:00Z', false],
  ['6 days 23 hours with a UTC offset', '2026-10-30T21:00:00+08:00', true],
  ['exactly 7 days with a UTC offset', '2026-10-30T20:00:00+08:00', false],
] as [string, string, boolean][])('latest completion at %s respects the rolling undo window', (_, completed_at, expected) => {
  const days = [day('latest', { completed_at })];
  expect(canUndoCompletion(days, 'latest', new Date('2026-11-06T12:00:00Z'))).toBe(expected);
});

test('an older completion within seven days cannot undo when another day was completed later', () => {
  const days = [
    day('latest', { completed_at: '2026-11-03T12:00:00Z' }),
    day('older', { day_of_week: 4, completed_at: '2026-11-02T12:00:00Z' }),
  ];
  const now = new Date('2026-11-06T12:00:00Z');
  expect(canUndoCompletion(days, 'older', now)).toBe(false);
  expect(canUndoCompletion(days, 'latest', now)).toBe(true);
});

test('115 late completion belongs to the picked gym-day and undo still starts when it was submitted', () => {
  const submitted = new Date(2026, 11, 1, 9).toISOString();
  const days = [day('late', { completed_at: submitted, actual_completion_date: '2026-11-24' }), day('next', { day_of_week: 2 })];
  expect(completedToday(days, new Date(2026, 11, 1, 10))).toBeNull();
  expect(completedToday(days, new Date(2026, 10, 25, 3, 59))?.id).toBe('late');
  expect(canUndoCompletion(days, 'late', new Date(2026, 11, 2, 9))).toBe(true);
  expect(cursorDay(days)?.id).toBe('next');
});

test('121 cursor skips a partially logged day at 04:00 and keeps an untouched day selectable', () => {
  const days = [day('yesterday'), day('later', { day_of_week: 2 })];
  const lastSet = { plan_day_id: 'yesterday', plan_exercise_id: null, logged_at: new Date(2026, 11, 7, 3, 59).toISOString() };
  expect(cursorDay(days, [lastSet], '2026-12-06')?.id).toBe('yesterday');
  expect(cursorDay(days, [lastSet], '2026-12-07')?.id).toBe('later');
});

test('121 a completed day remains writable until the following 04:00', () => {
  const finished = day('done', { completed_at: new Date(2026, 11, 7, 23).toISOString(), actual_completion_date: '2026-12-07' });
  expect(canWriteTrainingDay(plan([finished]), finished.id, new Date(2026, 11, 8, 3, 59))).toBe(true);
  expect(canWriteTrainingDay(plan([finished]), finished.id, new Date(2026, 11, 8, 4))).toBe(false);
});

test('135 a published day allows open prescriptions and today’s corrections after 04:00, never backfill or past extras', () => {
  const now = new Date(2026, 11, 25, 4);
  const days = [
    day('new'),
    day('today', { completed_at: now.toISOString() }),
    day('old', { completed_at: done }),
    day('silent', { completed_at: now.toISOString(), actual_completion_date: '2026-12-24', completion_source: 'silent' }),
    day('history', { completed_at: now.toISOString(), completion_source: 'backfill' }),
  ];
  const open = { needsResult: true, sourceLog: null };
  const recorded = { needsResult: false, sourceLog: { logged_date: '2026-12-24' } };
  const fresh = { needsResult: false, sourceLog: { logged_date: '2026-12-25' } };
  const permissions = (id: string) => [undefined, open, recorded, fresh, { ...fresh, kind: 'extra' },
    { ...fresh, sourceLog: { ...fresh.sourceLog, filled_by: 'hold' as const } }].map(row => canWriteTrainingDay(plan(days), id, now, row));
  expect(permissions('new')).toEqual([true, true, true, true, true, true]);
  expect(permissions('today')).toEqual(permissions('new'));
  expect(permissions('old')).toEqual([false, true, false, true, false, false]);
  expect(permissions('silent')).toEqual(permissions('old'));
  expect(permissions('history')).toEqual([false, false, false, false, false, false]);
  expect(canWriteTrainingDay(plan(days, { status: 'paused' }), 'old', now, open)).toBe(false);
  expect(canWriteTrainingDay(plan(days), 'old', new Date(2026, 11, 26, 3, 59), fresh)).toBe(true);
  expect(canWriteTrainingDay(plan(days), 'old', new Date(2026, 11, 26, 4), fresh)).toBe(false);
});

test('only coach approval removes a missed day from the cursor, even across weeks', () => {
  const skip = { id: 'request', reason: 'Away', requested_at: done, decided_at: null };
  const later = [
    day('25', { day_of_week: 5, completed_at: done }),
    day('28', { week_number: 2, completed_at: done }),
    day('30', { week_number: 2, day_of_week: 3 }),
  ];
  for (const status of ['pending', 'declined', 'approved'] as const) {
    const missed = day('23', { day_of_week: 3, skip: { ...skip, status } });
    expect(cursorDay([missed, ...later])?.id).toBe(status === 'approved' ? '30' : '23');
    expect(canWriteTrainingDay(plan([missed]), '23')).toBe(status !== 'approved');
    expect(cursorDay([missed])?.id).toBe(status === 'approved' ? undefined : '23');
  }
  expect(cursorDay([day('23', { day_of_week: 3 }), ...later])?.id).toBe('23');
});
