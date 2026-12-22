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
    const target = available.find(cell => cell.isCurrent) ?? available.find(cell => cell.status !== 'done') ?? available[0];
    return { monday: start, dayID: target?.day.id ?? null };
  }
  return {
    cells, window: plan?.date_window, week: monday ? { monday, cells: onPage(monday), calendarCells: calendarPage(cells, monday) } : null,
    selectedDay, todayDay, previousPage: adjacent(-1), nextPage: adjacent(1),
    daysBehind: current && plan ? Math.max(0,
      (Date.parse(today) - Date.parse(recommendedDate(plan, current))) / 86_400_000,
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

export type TrainingDateTargets = {
  moves: Map<string, WeekDateChange[]>;
  blockedByNextPlan: Set<string>;
};

/** All three pages share the same source and plan order, even while the finger is on another page. */
export function trainingDateTargets({ cells, window }: ReturnType<typeof trainingWeekStrip>, id: string): TrainingDateTargets {
  const moves = new Map<string, WeekDateChange[]>();
  const blockedByNextPlan = new Set<string>();
  const source = cells.find(cell => cell.day.id === id);
  if (!window || !source || source.status === 'done') return { moves, blockedByNextPlan };
  const monday = mondayOf(source.date);
  const completed = new Set(cells.filter(cell => cell.status === 'done').map(cell => cell.date));
  const occupied = new Set(cells.filter(cell => cell !== source).map(cell => cell.date));
  const movable = cells.filter(cell => cell.status !== 'done');
  const remaining = movable.filter(cell => cell !== source).map(cell => cell.date);
  const { to } = window;
  for (let offset = -7; offset < 14; offset++) {
    const target = offsetDate(monday, offset);
    if (target < window.from || completed.has(target) || target === source.date) continue;
    let gap = target;
    while (occupied.has(gap)) gap = offsetDate(gap, 1);
    const dates = [...remaining, gap].sort();
    const changes = movable.flatMap(({ day, ordinal, date }, index) => dates[index] === date ? [] : [{
      day_id: day.id, week: day.week_number, ordinal, from_date: date, to_date: dates[index], coach_date: day.coach_date ?? date,
    }]);
    if (to && changes.some(change => change.to_date > to)) blockedByNextPlan.add(target);
    else if (changes.length && (!to || target <= to)) moves.set(target, changes);
  }
  return { moves, blockedByNextPlan };
}
