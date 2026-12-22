import type { PlanDay, PlanDetail } from '@/api/domains/plans';
import { cursorDay, recommendedDate, sequenceDays, weekDayOrdinals, type ProgressState } from './sequence';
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
export type TrainingWeek = {
  number: number;
  status: 'completed' | 'current' | 'upcoming';
  completed: number;
  cells: TrainingWeekCell[];
  destinations: string[];
  calendarCells: TrainingCalendarCell[];
};

/** Selection is transient; absent or removed selections follow the completion cursor. */
export function trainingWeekStrip(plan: (Pick<PlanDetail, 'start_date' | 'anchor_weekday' | 'week_date_options'> & { days: readonly PlanDay[] }) | undefined, selectedDayID?: string | null, today = gymDayToday(), current = cursorDay(plan?.days ?? [])) {
  const sorted = sequenceDays(plan?.days ?? []);
  const todayDay = current ?? sorted.at(-1) ?? null;
  const selectedDay = sorted.find(day => day.id === selectedDayID) ?? todayDay;
  const weeks: TrainingWeek[] = [...new Set(sorted.map(day => day.week_number))].map(number => {
    const weekDays = sorted.filter(day => day.week_number === number);
    const ordinals = weekDayOrdinals(weekDays);
    const cells: TrainingWeekCell[] = weekDays.map(day => {
      const date = recommendedDate(plan!, day);
      return {
        day,
        ordinal: ordinals.get(day.id)!,
        status: day.completed_at != null ? 'done' : day.id === current?.id ? 'current' : 'upcoming',
        isCurrent: day.id === current?.id,
        isSelected: day.id === selectedDay?.id,
        date,
        isBehind: day.completed_at == null && date < today,
      };
    });
    const coachDates = cells.map(cell => cell.day.coach_date ?? cell.date).sort();
    const start = new Date(`${coachDates[0]}T00:00:00Z`);
    const end = new Date(`${coachDates.at(-1)}T00:00:00Z`);
    const dayCount = Math.max(7, (end.getTime() - start.getTime()) / 86_400_000 + 1);
    const calendarCells = Array.from({ length: dayCount }, (_, offset) => {
      const date = new Date(start);
      date.setUTCDate(date.getUTCDate() + offset);
      const dateText = date.toISOString().slice(0, 10);
      const training = cells.filter(cell => cell.date === dateText);
      const weekday = date.getUTCDay();
      return training.length
        ? training.map((cell): TrainingCalendarCell => ({ ...cell, kind: 'training', weekday }))
        : [{ kind: 'rest', date: dateText, weekday, original: coachDates.includes(dateText) } satisfies TrainingCalendarCell];
    }).flat();
    const options = plan?.week_date_options?.find(option => option.week_number === number);
    const destinations = calendarCells.filter(cell => cell.kind === 'rest' && options?.dates.includes(cell.date))
      .map(cell => cell.date);
    return {
      number, destinations,
      status: !current || number < current.week_number ? 'completed' : number === current.week_number ? 'current' : 'upcoming',
      completed: weekDays.filter(day => day.completed_at != null).length,
      cells, calendarCells,
    };
  });
  const weekIndex = weeks.findIndex(candidate => candidate.number === selectedDay?.week_number);
  const week = weeks[weekIndex] ?? null;
  const defaultDayID = (target?: TrainingWeek) =>
    target?.cells.find(cell => cell.isCurrent)?.day.id ?? target?.cells[0]?.day.id ?? null;
  return {
    weeks, week, selectedDay, todayDay,
    daysBehind: current && plan ? Math.max(0,
      (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${recommendedDate(plan, current)}T00:00:00Z`)) / 86_400_000,
    ) : 0,
    previousDayID: defaultDayID(weeks[weekIndex - 1]),
    nextDayID: defaultDayID(weeks[weekIndex + 1]),
    showBackToToday: selectedDay?.id !== todayDay?.id,
    indicators: weeks.length > 8 ? [] : weeks.map(candidate => ({
      number: candidate.number,
      isSelected: candidate.number === week?.number,
      isCurrent: candidate.status === 'current',
    })),
  };
}

export type WeekDateChange = {
  day_id: string;
  ordinal: number;
  from_date: string;
  to_date: string;
  coach_date: string;
};

export function moveWeekDay(week: TrainingWeek, id: string, target: string): WeekDateChange[] {
  const movable = week.cells.filter(cell => cell.status !== 'done');
  if (!week.destinations.includes(target) || !movable.some(cell => cell.day.id === id)) return [];
  const dates = movable.map(cell => cell.day.id === id ? target : cell.date).sort();
  return movable.flatMap(({ day, ordinal, date }, index) => dates[index] === date ? [] : [{
    day_id: day.id, ordinal, from_date: date, to_date: dates[index], coach_date: day.coach_date ?? date,
  }]);
}
