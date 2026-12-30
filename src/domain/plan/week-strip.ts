import type { PlanDay, PlanDetail } from '@/api/domains/plans';
import { cursorDay, recommendedDate, sequenceDays, type ProgressState } from './sequence';
import { gymDayToday } from './workout-date-policy';

export type TrainingWeekCell = {
  day: PlanDay;
  ordinal: number;
  status: ProgressState;
  isCurrent: boolean;
  isSelected: boolean;
  date: string;
  isBehind: boolean;
};
export type TrainingCalendarCell = { date: string; weekday: number } & (
  | ({ kind: 'training' } & TrainingWeekCell)
  | { kind: 'rest'; original: boolean }
);
export function offsetDate(date: string, days: number) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000;
}

export function mondayOf(date: string) {
  return offsetDate(date, 1 - (new Date(date + 'T00:00:00Z').getUTCDay() || 7));
}

export function calendarPage(cells: TrainingWeekCell[], monday: string): TrainingCalendarCell[] {
  return Array.from({ length: 7 }, (_, index) => {
    const date = offsetDate(monday, index);
    const weekday = (index + 1) % 7;
    const matches = cells.filter(cell => cell.date === date);
    const training = matches.find(cell => cell.isSelected) ?? matches.find(cell => cell.isCurrent) ?? matches[0];
    return training ? { ...training, kind: 'training', weekday } :
      { kind: 'rest', date, weekday, original: cells.some(cell => cell.day.coach_date === date) };
  });
}

export type CalendarPage = { monday: string; dayID: string | null };

/** Calendar navigation can stop on a blank week without changing the workout selection. */
export function trainingWeekStrip(
  plan: (Pick<PlanDetail, 'start_date' | 'anchor_weekday' | 'date_window'> & { days: readonly PlanDay[] }) | undefined,
  selectedDayID?: string | null, today = gymDayToday(), current = cursorDay(plan?.days ?? []), page?: string,
) {
  const sorted = sequenceDays(plan?.days ?? []);
  const todayDay = current ?? sorted.at(-1) ?? null;
  const selectedDay = sorted.find(day => day.id === selectedDayID) ?? todayDay;
  let ordinal = 0;
  const cells: TrainingWeekCell[] = sorted.map((day, index) => {
    const date = recommendedDate(plan!, day);
    if (sorted[index - 1]?.week_number !== day.week_number) ordinal = 0;
    return {
      day, date, ordinal: ++ordinal,
      status: day.completed_at != null ? 'done' : day.id === current?.id ? 'current' : 'upcoming',
      isCurrent: day.id === current?.id, isSelected: day.id === selectedDay?.id,
      isBehind: day.completed_at == null && date < today,
    };
  });
  const dates = cells.flatMap(cell => [cell.date, cell.day.coach_date ?? cell.date]).sort();
  const first = dates.length ? mondayOf(dates[0]) : null;
  const last = dates.length ? mondayOf(dates.at(-1)!) : null;
  const monday = page && first && last && page >= first && page <= last ? page
    : selectedDay ? mondayOf(recommendedDate(plan!, selectedDay)) : null;
  function onPage(start: string) {
    const end = offsetDate(start, 7);
    return cells.filter(cell => cell.date >= start && cell.date < end).sort((a, b) => a.date.localeCompare(b.date));
  }
  function adjacent(direction: number): CalendarPage | null {
    if (!monday || !first || !last) return null;
    const start = offsetDate(monday, direction * 7);
    if (start < first || start > last) return null;
    const available = onPage(start);
    const target = available.find(cell => cell.isCurrent) ?? available.find(cell => cell.status !== 'done' && cell.day.skip?.status !== 'approved') ?? available[0];
    return { monday: start, dayID: target?.day.id ?? null };
  }
  return {
    cells, today, start: plan?.start_date, window: plan?.date_window, week: monday ? { monday, cells: onPage(monday), calendarCells: calendarPage(cells, monday) } : null,
    selectedDay, todayDay, previousPage: adjacent(-1), nextPage: adjacent(1),
    daysBehind: current && plan ? Math.max(0,
      daysBetween(recommendedDate(plan, current), today),
    ) : 0,
    showBackToToday: selectedDay?.id !== todayDay?.id,
  };
}

export type WeekDateChange = {
  day_id: string;
  week: number;
  ordinal: number;
  from_date: string;
  to_date: string;
  coach_date: string;
};

type Strip = ReturnType<typeof trainingWeekStrip>;

export function calendarSource({ cells, window, week }: Strip, pressedID?: string) {
  if (!window || !week) return;
  const available = week.cells.filter(cell => cell.status !== 'done');
  return available.find(cell => cell.day.id === pressedID) ?? available.find(cell => cell.isSelected)
    ?? available[0] ?? cells.find(cell => cell.status !== 'done');
}

function nextAvailable(proposed: string, previous: string | undefined, completed: Set<string>) {
  let date = previous && proposed <= previous ? offsetDate(previous, 1) : proposed;
  while (completed.has(date)) date = offsetDate(date, 1);
  return date;
}

export function resetTrainingDates(cells: TrainingWeekCell[]) {
  const completed = new Set(cells.filter(cell => cell.status === 'done').map(cell => cell.date));
  let previous: string | undefined;
  return cells.map(cell => {
    if (cell.status === 'done') return cell;
    previous = nextAvailable(cell.day.coach_date ?? cell.date, previous, completed);
    return { ...cell, date: previous };
  });
}

function dateChange({ day, ordinal, date }: TrainingWeekCell, landing: string): WeekDateChange {
  return { day_id: day.id, week: day.week_number, ordinal, from_date: date, to_date: landing, coach_date: day.coach_date ?? date };
}

// Reset may change workouts on either side of the source. Always diff against the opening dates.
export function calendarPreview(cells: TrainingWeekCell[], base: TrainingWeekCell[], moves: WeekDateChange[] = []) {
  const picked = new Map(moves.map(move => [move.day_id, move.to_date]));
  const positions = new Map<string, string>();
  const changes: WeekDateChange[] = [];
  cells.forEach((cell, index) => {
    const date = picked.get(cell.day.id) ?? base[index].date;
    positions.set(cell.day.id, date);
    if (cell.date !== date) changes.push(dateChange(cell, date));
  });
  return { positions, changes };
}

export function trainingDateTargets({ cells, window, start, week, today }: Strip, id: string, shiftRest = false) {
  const moves = new Map<string, WeekDateChange[]>();
  const blockedByNextPlan = new Set<string>();
  const dates: string[] = [];
  const movable = cells.filter(cell => cell.status !== 'done');
  const index = movable.findIndex(cell => cell.day.id === id);
  if (!window || !start || !week || index < 0) return { dates, moves, blockedByNextPlan };
  const source = movable[index];
  const previous = movable[index - 1];
  const completed = new Set(cells.filter(cell => cell.status === 'done').map(cell => cell.date));
  const first = [mondayOf(start), offsetDate(week.monday, -21)].sort()[1];
  const last = [offsetDate(week.monday, 28), offsetDate(mondayOf(today), 21)].sort()[1];
  const from = source.date < first ? mondayOf(source.date) : first;
  const end = offsetDate(source.date > last ? mondayOf(source.date) : last, 7);
  for (let target = from; target < end; target = offsetDate(target, 1)) {
    dates.push(target);
    if (target < window.from || completed.has(target) || target === source.date || (previous && target <= previous.date)) continue;
    const changes: WeekDateChange[] = [];
    const delay = shiftRest ? daysBetween(source.date, target) : 0;
    let landing = target;
    for (let i = index; i < movable.length; i++) {
      const { date } = movable[i];
      if (i !== index) {
        if (target < source.date || (!delay && date > landing)) break;
        landing = nextAvailable(offsetDate(date, delay), landing, completed);
      }
      changes.push(dateChange(movable[i], landing));
    }
    if (window.to && landing > window.to) blockedByNextPlan.add(target);
    else moves.set(target, changes);
  }
  return { dates, moves, blockedByNextPlan };
}
