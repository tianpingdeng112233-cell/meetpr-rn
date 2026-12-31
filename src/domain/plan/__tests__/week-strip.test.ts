import { expect, jest, test } from '@jest/globals';
import { day, plan } from '../test-fixtures';
import { calendarSource, resetTrainingDates, trainingDateTargets, trainingWeekStrip } from '../week-strip';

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
  expect(strip.week?.monday).toBe('2026-09-14');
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
  expect(current.previousPage?.dayID).toBe('past');
  expect(current.nextPage?.dayID).toBe('future');
  const first = trainingWeekStrip(plan(days), current.previousPage?.dayID);
  expect(first.previousPage).toBeNull();
  expect(first.nextPage?.dayID).toBe('current');
  const last = trainingWeekStrip(plan(days), current.nextPage?.dayID);
  expect(last.previousPage?.dayID).toBe('current');
  expect(last.nextPage).toBeNull();
  expect(last.showBackToToday).toBe(true);
  expect(trainingWeekStrip(plan(days), last.previousPage?.dayID).selectedDay?.id).toBe('current');
  const expanded = [...days, day('future-first', { week_number: 3, day_of_week: 2 })];
  expect(trainingWeekStrip(plan(expanded)).nextPage?.dayID).toBe('future-first');
});

test('147 paging avoids approved days, manual selection and calendar moves still work', () => {
  const skip = { id: 'request', status: 'approved' as const, requested_at: done, decided_at: done, reason: 'Away' };
  const fixture = plan([...days, day('skipped', { week_number: 3, day_of_week: 2, skip })], {
    date_window: { from: '2026-09-07', to: null },
  });
  expect(trainingWeekStrip(fixture).nextPage?.dayID).toBe('future');
  const selected = trainingWeekStrip(fixture, 'skipped');
  expect(selected.selectedDay?.id).toBe('skipped');
  expect(calendarSource(selected)?.day.id).toBe('skipped');
});

test('a Wednesday start puts the end of W2 and start of W3 together without renumbering', () => {
  const fixture = plan([
    day('sat', { week_number: 2, day_of_week: 4, completed_at: done }),
    day('sun', { week_number: 2, day_of_week: 5, completed_at: done }),
    day('tue', { week_number: 2, day_of_week: 7 }),
    day('wed', { week_number: 3 }),
  ], { start_date: '2026-12-09' });
  const strip = trainingWeekStrip(fixture);
  expect(strip.week?.monday).toBe('2026-12-21');
  expect(strip.week?.cells.map(c => [c.day.week_number, c.ordinal])).toEqual([[2, 3], [3, 1]]);
  expect(trainingWeekStrip(fixture, 'wed').week?.monday).toBe('2026-12-21');
  expect(strip.previousPage).toEqual({ monday: '2026-12-14', dayID: 'sat' });
});

test('an empty page preserves selection and points onward to the first unfinished day', () => {
  const fixture = plan([day('a'), day('b', { week_number: 3, completed_at: done }),
    day('c', { week_number: 3, day_of_week: 2 })]);
  expect(trainingWeekStrip(fixture).nextPage).toEqual({ monday: '2026-09-14', dayID: null });
  const empty = trainingWeekStrip(fixture, 'a', undefined, undefined, '2026-09-14');
  expect(empty.week?.cells).toEqual([]);
  expect(empty.selectedDay?.id).toBe('a');
  expect(empty.showBackToToday).toBe(false);
  expect(empty.nextPage).toEqual({ monday: '2026-09-21', dayID: 'c' });
  expect(empty.previousPage?.dayID).toBe('a');
});

test('empty and completed plans and removed selections keep a safe default without a false current day', () => {
  expect(trainingWeekStrip(plan([]))).toMatchObject({ cells: [], selectedDay: null, week: null, previousPage: null, nextPage: null, showBackToToday: false });
  expect(trainingWeekStrip(plan(days), 'removed').selectedDay?.id).toBe('current');
  const finished = trainingWeekStrip(plan(days.map(item => ({ ...item, completed_at: done }))));
  expect(finished.selectedDay?.id).toBe('future');
  expect(finished.cells.every(cell => !cell.isCurrent && cell.status === 'done')).toBe(true);
  expect(trainingWeekStrip(plan(days.map(item => item.id === 'current' ? { ...item, completed_at: done } : item))).selectedDay?.id).toBe('later');
});

test('four training days produce seven calendar cells starting Monday', () => {
  const strip = trainingWeekStrip(plan([
    day('tue', { day_of_week: 2, completed_at: done }),
    day('thu', { day_of_week: 4 }),
    day('sat', { day_of_week: 6 }),
    day('sun', { day_of_week: 7 }),
  ]));
  expect(strip.week?.calendarCells.map(cell => [cell.kind, cell.date, cell.weekday])).toEqual([
    ['rest', '2026-09-07', 1], ['training', '2026-09-08', 2],
    ['rest', '2026-09-09', 3],
    ['training', '2026-09-10', 4],
    ['rest', '2026-09-11', 5],
    ['training', '2026-09-12', 6],
    ['training', '2026-09-13', 0],
  ]);
  expect(strip.week?.calendarCells.filter(cell => cell.kind === 'training')).toMatchObject([
    { day: { id: 'tue' }, ordinal: 1, status: 'done', isCurrent: false, isSelected: false },
    { day: { id: 'thu' }, ordinal: 2, status: 'current', isCurrent: true, isSelected: true },
    { day: { id: 'sat' }, ordinal: 3, status: 'upcoming', isCurrent: false, isSelected: false },
    { day: { id: 'sun' }, ordinal: 4, status: 'upcoming', isCurrent: false, isSelected: false },
  ]);
});

test('effective and coach dates both extend the range and show empty original circles on their own pages', () => {
  const fixture = plan([day('first', { coach_date: '2026-08-31' }),
    day('last', { day_of_week: 5, shifted_to_date: '2026-09-15' })]);
  const strip = trainingWeekStrip(fixture);
  expect(strip.week?.calendarCells).toHaveLength(7);
  expect(strip.nextPage).toEqual({ monday: '2026-09-14', dayID: 'last' });
  const first = trainingWeekStrip(fixture, 'first', undefined, undefined, '2026-08-31');
  expect(first.week?.calendarCells[0]).toMatchObject({ kind: 'rest', original: true });
  expect(first.previousPage).toBeNull();
});

test('legacy same-date training days share a weekday slot and both remain selectable', () => {
  const fixture = plan([day('second', { day_of_week: 4 }),
    day('first', { day_of_week: 2, shifted_to_date: '2026-09-10', completed_at: done })]);
  for (const id of ['first', 'second']) {
    const strip = trainingWeekStrip(fixture, id);
    expect(strip.week?.calendarCells).toHaveLength(7);
    expect(strip.week?.cells).toHaveLength(2);
    expect(strip.week?.calendarCells[3]).toMatchObject({ day: { id }, isSelected: true });
  }
});

test('a Wednesday anchor spans two calendar pages across a month and DST boundary', () => {
  const strip = trainingWeekStrip(plan(
    [1, 2, 3, 4, 5, 6, 7].map(weekday => day(`d${weekday}`, { day_of_week: weekday })),
    { start_date: '2026-10-25', anchor_weekday: 3 },
  ));
  expect(strip.week?.calendarCells.map(cell => [cell.kind, cell.date, cell.weekday])).toEqual([
    ['rest', '2026-10-26', 1], ['rest', '2026-10-27', 2],
    ['training', '2026-10-28', 3], ['training', '2026-10-29', 4],
    ['training', '2026-10-30', 5], ['training', '2026-10-31', 6],
    ['training', '2026-11-01', 0],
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
  expect(strip.cells).toMatchObject(expected);
  expect(strip.week?.calendarCells.filter(cell => cell.kind === 'training')).toMatchObject(expected.slice(0, 4));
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
  expect(strip.week?.calendarCells).toHaveLength(7);
  expect(strip.week?.calendarCells[0]).toMatchObject({ date: '2026-09-07', kind: 'rest', original: true });
  expect(strip.week?.calendarCells[2]).toMatchObject({ day: { id: 'done' } });
  expect(strip.week?.calendarCells[4]).toMatchObject({ day: { id: 'd1' }, isSelected: true });
});

const movableDays = [
  day('sat', { week_number: 2, day_of_week: 4, completed_at: done }),
  day('sun', { week_number: 2, day_of_week: 5, completed_at: done }),
  day('tue', { week_number: 2, day_of_week: 7 }),
  day('wed', { week_number: 3 }), day('fri', { week_number: 3, day_of_week: 3 }),
];
const adjustable = plan(movableDays, { start_date: '2026-12-09', date_window: { from: '2026-12-18', to: null } });

const behind = plan(Array.from({ length: 12 }, (_, i) => day('d' + i, {
  week_number: 1 + Math.floor(i / 3), day_of_week: [1, 3, 4][i % 3],
  completed_at: i < 3 ? done : null, shifted_to_date: i === 2 ? '2026-12-27' : null,
})), { start_date: '2026-12-09', date_window: { from: '2026-12-09', to: null } });

test('143 choosing Dec 28 lands there and only pushes workouts that are in the way', () => {
  const strip = trainingWeekStrip(behind, null, '2026-12-28');
  const moves = trainingDateTargets(strip, 'd3').moves.get('2026-12-28');
  expect(moves?.map(change => change.to_date)).toEqual([
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01',
    '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05',
  ]);
});

test('moving past a completed day skips it and pushes a run to the first gap, subject to the next plan', () => {
  const fixture = { ...adjustable, days: [...movableDays,
    day('thu', { week_number: 3, day_of_week: 2, completed_at: done })] };
  const moves = trainingDateTargets(trainingWeekStrip(fixture), 'tue').moves;
  expect(moves.has('2026-12-24')).toBe(false);
  expect(moves.get('2026-12-23')?.map(c => [c.day_id, c.to_date])).toEqual([
    ['tue', '2026-12-23'], ['wed', '2026-12-25'], ['fri', '2026-12-26'],
  ]);
  const limited = trainingWeekStrip({ ...fixture, date_window: { from: '2026-12-21', to: '2026-12-25' } });
  expect(trainingDateTargets(limited, 'tue').blockedByNextPlan).toContain('2026-12-23');
  expect(trainingDateTargets(limited, 'tue').moves.has('2026-12-23')).toBe(false);
  expect(trainingDateTargets(limited, 'tue').moves.has('2026-12-21')).toBe(true);
});

test('an unchanged workout beyond the window does not block earlier moves, but pushing past the limit does', () => {
  const strip = trainingWeekStrip({ ...adjustable, date_window: { from: '2026-12-21', to: '2026-12-23' } });
  const { moves, blockedByNextPlan } = trainingDateTargets(strip, 'tue');
  // Friday 25 stays put. Moving Tuesday 22 to Monday 21 only changes Tuesday.
  expect(moves.get('2026-12-21')).toMatchObject([{ day_id: 'tue', to_date: '2026-12-21' }]);
  expect(blockedByNextPlan.has('2026-12-21')).toBe(false);
  // Dropping onto Wednesday 23 pushes it to Thursday 24.
  expect(moves.has('2026-12-23')).toBe(false);
  expect(blockedByNextPlan.has('2026-12-23')).toBe(true);
});

test('143 shift the rest preserves spacing and reports a boundary caused only by the last move', () => {
  const strip = trainingWeekStrip(behind, null, '2026-12-28');
  const shifted = trainingDateTargets(strip, 'd3', true);
  expect(shifted.moves.get('2026-12-28')?.map(change => change.to_date)).toEqual([
    '2026-12-28', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-06',
    '2027-01-07', '2027-01-11', '2027-01-13', '2027-01-14',
  ]);
  const limited = { ...strip, window: { from: behind.start_date, to: '2027-01-13' } };
  expect(trainingDateTargets(limited, 'd3').moves.has('2026-12-28')).toBe(true);
  expect(trainingDateTargets(limited, 'd3', true).blockedByNextPlan.has('2026-12-28')).toBe(true);
});

test('143 a press prefers that unfinished workout, then the visible selection, page, or plan', () => {
  const strip = trainingWeekStrip(behind, 'd4', '2026-12-28');
  expect(calendarSource(strip, 'd5')?.day.id).toBe('d5');
  expect(calendarSource(strip)?.day.id).toBe('d4');
  const completed = trainingWeekStrip(behind, 'd2');
  expect(calendarSource(completed, 'd2')?.day.id).toBe('d6');
  expect(calendarSource(trainingWeekStrip(behind, 'd0'))?.day.id).toBe('d3');
  expect(calendarSource(trainingWeekStrip(plan(movableDays)))).toBeUndefined();
  expect(calendarSource(trainingWeekStrip({ ...behind, days: behind.days.slice(0, 3) }))).toBeUndefined();
});

test('143 calendar spans whole weeks from the plan through today + 3 or page + 4 and includes a distant source', () => {
  const strip = trainingWeekStrip(behind, 'd3', '2026-12-28');
  const { dates } = trainingDateTargets(strip, 'd3');
  expect([dates[0], dates.at(-1), dates.length]).toEqual(['2026-12-07', '2027-01-24', 49]);
  const later = trainingWeekStrip(behind, 'd9', '2026-12-28');
  expect(trainingDateTargets(later, 'd9').dates.at(-1)).toBe('2027-01-31');
  const remote = { ...later, week: { ...later.week!, monday: '2027-03-15' } };
  expect(trainingDateTargets(remote, 'd3').dates[0]).toBe('2026-12-14');
  const early = { ...strip, week: { ...strip.week!, monday: '2026-12-07' }, today: '2026-12-07' };
  expect(trainingDateTargets(early, 'd11').dates.at(-1)).toBe('2027-01-10');
});

test.each([true, false])('143 moving earlier only changes the source, respecting completed days and previous unfinished (shift %s)', shift => {
  const strip = trainingWeekStrip(behind, null, '2026-12-28');
  const { moves } = trainingDateTargets(strip, 'd3', shift);
  expect(moves.get('2026-12-12')).toMatchObject([{ day_id: 'd3', to_date: '2026-12-12' }]);
  for (const date of ['2026-12-08', '2026-12-09', '2026-12-16', '2026-12-27']) expect(moves.has(date)).toBe(false);
  expect(trainingDateTargets(strip, 'd4', shift).moves.has('2026-12-16')).toBe(false);
  expect(trainingDateTargets(strip, 'd4', shift).moves.has('2026-12-12')).toBe(false);
  expect(trainingDateTargets(strip, 'd2', shift).moves.size).toBe(0);
});

test('143 shifting across a completion skips it, keeps strict order and leaves the next gap intact', () => {
  const strip = trainingWeekStrip(behind, null, '2026-12-28');
  expect(trainingDateTargets(strip, 'd3', true).moves.get('2026-12-25')?.slice(0, 4).map(c => c.to_date))
    .toEqual(['2026-12-25', '2026-12-28', '2026-12-29', '2027-01-01']);
});

test('143 reset leaves completed days fixed, finds the next free slot and uses that baseline for further picks', () => {
  const fixture = plan([
    day('a', { shifted_to_date: '2026-09-15', coach_date: '2026-09-07' }),
    day('b', { day_of_week: 2, shifted_to_date: '2026-09-16', coach_date: '2026-09-08' }),
    day('done', { day_of_week: 3, shifted_to_date: '2026-09-07', completed_at: done, coach_date: '2026-09-09' }),
    day('later', { day_of_week: 7, shifted_to_date: '2026-09-17' }),
  ], { date_window: { from: '2026-09-07', to: null } });
  const strip = trainingWeekStrip(fixture, 'a', '2026-09-15');
  const cells = resetTrainingDates(strip.cells);
  expect(cells.map(c => c.date)).toEqual(['2026-09-08', '2026-09-09', '2026-09-07', '2026-09-17']);
  expect(trainingDateTargets({ ...strip, cells }, 'a', true).moves.get('2026-09-10')?.map(c => c.to_date))
    .toEqual(['2026-09-10', '2026-09-11', '2026-09-19']);
  expect(strip.cells[0].date).toBe('2026-09-15');
});
