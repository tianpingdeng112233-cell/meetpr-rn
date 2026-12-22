import { expect, jest, test } from '@jest/globals';
import { day, plan } from '../test-fixtures';
import { moveWeekDay, trainingWeekStrip } from '../week-strip';

const done = '2026-09-07T12:00:00Z';
const days = [
  day('future', { week_number: 3, day_of_week: 4 }),
  day('current', { week_number: 2, day_of_week: 4 }),
  day('past', { completed_at: done }),
  day('earlier', { week_number: 2, day_of_week: 2, completed_at: done }),
  day('later', { week_number: 2, day_of_week: 6 }),
];

test('defaults to the current week and keeps selection independent of day progress', () => {
  const strip = trainingWeekStrip(plan(days));
  expect(strip.weeks.map(week => [week.number, week.status, week.completed, week.cells.length]))
    .toEqual([[1, 'completed', 1, 1], [2, 'current', 1, 3], [3, 'upcoming', 0, 1]]);
  expect(strip.week?.number).toBe(2);
  expect(strip.selectedDay?.id).toBe('current');
  expect(strip.showBackToToday).toBe(false);
  expect(strip.week?.cells.map(cell => [cell.day.id, cell.ordinal, cell.status, cell.isCurrent, cell.isSelected]))
    .toEqual([
      ['earlier', 1, 'done', false, false],
      ['current', 2, 'current', true, true],
      ['later', 3, 'upcoming', false, false],
    ]);
  const selected = trainingWeekStrip(plan(days), 'later');
  expect(selected.showBackToToday).toBe(true);
  expect(selected.week?.cells.map(cell => [cell.isCurrent, cell.isSelected]))
    .toEqual([[false, false], [true, false], [false, true]]);
});

test('week navigation selects the first day except when returning to the current week and stops at both ends', () => {
  const current = trainingWeekStrip(plan(days));
  expect(current.previousDayID).toBe('past');
  expect(current.nextDayID).toBe('future');
  const first = trainingWeekStrip(plan(days), current.previousDayID);
  expect(first.previousDayID).toBeNull();
  expect(first.nextDayID).toBe('current');
  const last = trainingWeekStrip(plan(days), current.nextDayID);
  expect(last.previousDayID).toBe('current');
  expect(last.nextDayID).toBeNull();
  expect(last.showBackToToday).toBe(true);
  expect(trainingWeekStrip(plan(days), last.previousDayID).selectedDay?.id).toBe('current');
  const expanded = [...days, day('future-first', { week_number: 3, day_of_week: 2 })];
  expect(trainingWeekStrip(plan(expanded)).nextDayID).toBe('future-first');
});

test('week indicators identify viewed and current weeks, and disappear above eight weeks', () => {
  expect(trainingWeekStrip(plan(days), 'future').indicators).toEqual([
    { number: 1, isSelected: false, isCurrent: false },
    { number: 2, isSelected: false, isCurrent: true },
    { number: 3, isSelected: true, isCurrent: false },
  ]);
  const eight = Array.from({ length: 8 }, (_, index) => day(`w${index}`, { week_number: index + 1 }));
  expect(trainingWeekStrip(plan(eight)).indicators).toHaveLength(8);
  expect(trainingWeekStrip(plan([...eight, day('ninth', { week_number: 9 })])).indicators).toEqual([]);
});

test('empty and completed plans and removed selections keep a safe default without a false current day', () => {
  expect(trainingWeekStrip(plan([]))).toMatchObject({ weeks: [], selectedDay: null, week: null, previousDayID: null, nextDayID: null, showBackToToday: false });
  expect(trainingWeekStrip(plan(days), 'removed').selectedDay?.id).toBe('current');
  const finished = trainingWeekStrip(plan(days.map(item => ({ ...item, completed_at: done }))));
  expect(finished.selectedDay?.id).toBe('future');
  expect(finished.weeks.every(week => week.status === 'completed')).toBe(true);
  expect(finished.weeks.flatMap(week => week.cells).every(cell => !cell.isCurrent && cell.status === 'done')).toBe(true);
  expect(trainingWeekStrip(plan(days.map(item => item.id === 'current' ? { ...item, completed_at: done } : item))).selectedDay?.id).toBe('later');
});

test('four training days produce seven calendar cells starting at the first recommended date', () => {
  const strip = trainingWeekStrip(plan([
    day('tue', { day_of_week: 2, completed_at: done }),
    day('thu', { day_of_week: 4 }),
    day('sat', { day_of_week: 6 }),
    day('sun', { day_of_week: 7 }),
  ]));
  expect(strip.week?.calendarCells.map(cell => [cell.kind, cell.date, cell.weekday])).toEqual([
    ['training', '2026-09-08', 2],
    ['rest', '2026-09-09', 3],
    ['training', '2026-09-10', 4],
    ['rest', '2026-09-11', 5],
    ['training', '2026-09-12', 6],
    ['training', '2026-09-13', 0],
    ['rest', '2026-09-14', 1],
  ]);
  expect(strip.week?.calendarCells.filter(cell => cell.kind === 'training')).toMatchObject([
    { day: { id: 'tue' }, ordinal: 1, status: 'done', isCurrent: false, isSelected: false },
    { day: { id: 'thu' }, ordinal: 2, status: 'current', isCurrent: true, isSelected: true },
    { day: { id: 'sat' }, ordinal: 3, status: 'upcoming', isCurrent: false, isSelected: false },
    { day: { id: 'sun' }, ordinal: 4, status: 'upcoming', isCurrent: false, isSelected: false },
  ]);
});

test('a shifted final training day extends the calendar beyond seven days', () => {
  const strip = trainingWeekStrip(plan([
    day('first'), day('last', { day_of_week: 5, shifted_to_date: '2026-09-15' }),
  ]));
  expect(strip.week?.calendarCells.map(cell => [cell.kind, cell.date])).toEqual([
    ['training', '2026-09-07'], ['rest', '2026-09-08'], ['rest', '2026-09-09'],
    ['rest', '2026-09-10'], ['rest', '2026-09-11'], ['rest', '2026-09-12'],
    ['rest', '2026-09-13'], ['rest', '2026-09-14'], ['training', '2026-09-15'],
  ]);
});

test('two training days shifted to the same date each keep an adjacent selectable cell', () => {
  const strip = trainingWeekStrip(plan([
    day('second', { day_of_week: 4 }),
    day('first', { day_of_week: 2, shifted_to_date: '2026-09-10', completed_at: done }),
  ]), 'first');
  expect(strip.week?.calendarCells.map(cell => cell.kind === 'training'
    ? [cell.date, cell.day.id, cell.ordinal, cell.isCurrent, cell.isSelected]
    : [cell.date, 'rest'])).toEqual([
    ['2026-09-10', 'first', 1, false, true],
    ['2026-09-10', 'second', 2, true, false],
    ['2026-09-11', 'rest'], ['2026-09-12', 'rest'], ['2026-09-13', 'rest'],
    ['2026-09-14', 'rest'], ['2026-09-15', 'rest'], ['2026-09-16', 'rest'],
  ]);
});

test('seven training days fill the calendar with no rest cells across a month and DST boundary', () => {
  const strip = trainingWeekStrip(plan(
    [1, 2, 3, 4, 5, 6, 7].map(weekday => day(`d${weekday}`, { day_of_week: weekday })),
    { start_date: '2026-10-25', anchor_weekday: 3 },
  ));
  expect(strip.week?.calendarCells.map(cell => [cell.kind, cell.date, cell.weekday])).toEqual([
    ['training', '2026-10-28', 3], ['training', '2026-10-29', 4],
    ['training', '2026-10-30', 5], ['training', '2026-10-31', 6],
    ['training', '2026-11-01', 0], ['training', '2026-11-02', 1],
    ['training', '2026-11-03', 2],
  ]);
});

test('training cells independently mark only unfinished recommended dates before today as behind', () => {
  const strip = trainingWeekStrip(plan([
    day('done', { completed_at: done }),
    day('overdue', { day_of_week: 2 }),
    day('today', { day_of_week: 3 }),
    day('future', { day_of_week: 4 }),
    day('shifted', { day_of_week: 5, shifted_to_date: '2026-09-14' }),
  ]), null, '2026-09-09');
  const expected = [
    { date: '2026-09-07', isBehind: false },
    { date: '2026-09-08', isBehind: true },
    { date: '2026-09-09', isBehind: false },
    { date: '2026-09-10', isBehind: false },
    { date: '2026-09-14', isBehind: false },
  ];
  expect(strip.week?.cells).toMatchObject(expected);
  expect(strip.week?.calendarCells.filter(cell => cell.kind === 'training')).toMatchObject(expected);
});

test.each([
  ['2026-09-06', 0], ['2026-09-07', 0], ['2026-09-08', 1], ['2026-09-25', 18],
])('cursor days behind on %s is %i regardless of selection', (today, expected) => {
  expect(trainingWeekStrip(plan([day('current'), day('next', { week_number: 2 })]), 'next', today).daysBehind).toBe(expected);
});

test('days behind follows the shifted cursor, advances on completion and clears without a cursor', () => {
  const current = day('current', { shifted_to_date: '2026-09-09' });
  const next = day('next', { day_of_week: 4 });
  expect(trainingWeekStrip(plan([current, next]), null, '2026-09-11').daysBehind).toBe(2);
  expect(trainingWeekStrip(plan([{ ...current, completed_at: done }, next]), null, '2026-09-11').daysBehind).toBe(1);
  expect(trainingWeekStrip(plan([current, next].map(item => ({ ...item, completed_at: done }))), null, '2026-09-11').daysBehind).toBe(0);
  expect(trainingWeekStrip(undefined, null, '2026-09-11').daysBehind).toBe(0);
});

test('the default today follows the local 4am gym-day boundary', () => {
  jest.useFakeTimers({ now: new Date(2026, 8, 8, 3, 59, 59) });
  try {
    expect(trainingWeekStrip(plan([day('current')]))).toMatchObject({ daysBehind: 0, week: { cells: [{ isBehind: false }] } });
    jest.setSystemTime(new Date(2026, 8, 8, 4));
    expect(trainingWeekStrip(plan([day('current')]))).toMatchObject({ daysBehind: 1, week: { cells: [{ isBehind: true }] } });
  } finally { jest.useRealTimers(); }
});

test('moving D1 past a completed D2 keeps the coach span and leaves an empty original circle', () => {
  const strip = trainingWeekStrip(plan([
    day('d1', { coach_date: '2026-09-07', shifted_to_date: '2026-09-11' }),
    day('done', { day_of_week: 3, completed_at: done }),
    day('d3', { day_of_week: 5, coach_date: '2026-09-15', shifted_to_date: '2026-09-12' }),
  ]));
  expect(strip.week?.calendarCells).toHaveLength(9);
  expect(strip.week?.calendarCells[0]).toMatchObject({ date: '2026-09-07', kind: 'rest', original: true });
  expect(strip.week?.calendarCells[2]).toMatchObject({ day: { id: 'done' } });
  expect(strip.week?.calendarCells[4]).toMatchObject({ day: { id: 'd1' }, isSelected: true });
});

const adjustable = plan([
  day('d1', { completed_at: done }), day('d2', { day_of_week: 3 }), day('d3', { day_of_week: 5 }),
], { week_date_options: [{ week_number: 1, dates: ['2026-09-07', '2026-09-09', '2026-09-10', '2026-09-11', '2026-09-12'] }] });

test('only unoccupied dates explicitly offered for the displayed week are destinations', () => {
  expect(trainingWeekStrip(adjustable).week?.destinations).toEqual(['2026-09-10', '2026-09-12']);
  expect(trainingWeekStrip(plan(adjustable.days)).week?.destinations).toEqual([]);
  expect(trainingWeekStrip({ ...adjustable, week_date_options: [{ week_number: 2, dates: ['2026-09-10'] }] }).week?.destinations).toEqual([]);
});

test('moving overdue D2 beyond D3 redistributes only unfinished dates in D order', () => {
  const week = trainingWeekStrip(adjustable, 'd2', '2026-09-14').week!;
  expect(moveWeekDay(week, 'd2', '2026-09-12')).toMatchObject([
    { day_id: 'd2', ordinal: 2, from_date: '2026-09-09', to_date: '2026-09-11' },
    { day_id: 'd3', ordinal: 3, from_date: '2026-09-11', to_date: '2026-09-12' },
  ]);
  expect(moveWeekDay(week, 'd2', '2026-09-11')).toEqual([]);
  expect(moveWeekDay(week, 'd1', '2026-09-10')).toEqual([]);
  expect(moveWeekDay(week, 'd2', '2026-09-08')).toEqual([]);
});
