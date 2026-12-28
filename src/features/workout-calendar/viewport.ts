export const modes = ['names', 'moves', 'detail', 'list'] as const;
export type CalendarMode = typeof modes[number];
export type GridMode = Exclude<CalendarMode, 'list'>;
export type WorkoutMove = {
  accessibilityLabel?: string;
  name: string;
  segments?: readonly { setsReps: string; weight: string }[];
  onPress?: () => void;
};
type Target = { text: string; accessibilityLabel?: string; onPress?: () => void };
export type CalendarEntry = Target & (
  | { kind: 'jump' }
  | { kind: 'label'; style: 'solid' | 'outline' | 'green'; moves?: readonly WorkoutMove[] }
);
export type CalendarDay = { entries: readonly CalendarEntry[]; onPress?: () => void };
export type CalendarDays = Readonly<Record<string, CalendarDay>>;
export type Week = (string | null)[];

const pad = (n: number) => String(n).padStart(2, '0');
export function monthsBetween(first: string, last: string) {
  const months: string[] = [];
  let [year, month] = first.split('-').map(Number);
  while (month >= 1 && month <= 12 && year <= Number(last.slice(0, 4))) {
    const key = year + '-' + pad(month);
    if (key > last) break;
    months.push(key);
    if (++month === 13) { year++; month = 1; }
  }
  return months;
}

// Only weekday and day count use UTC arithmetic. Keys always represent local dates.
export function monthWeeks(month: string): Week[] {
  const [y, m] = month.split('-').map(Number);
  const start = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((start + count) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, column) => {
      const day = week * 7 + column + 1 - start;
      return day < 1 || day > count ? null : month + '-' + pad(day);
    }));
}

export function defaultDay(month: string, today: string, days: CalendarDays) {
  const now = today.slice(0, 7);
  const workouts = Object.keys(days).filter(key => key.startsWith(month) && (month !== now || key <= today)
    && days[key].entries.some(entry => entry.kind === 'label')).sort();
  return (month > now ? workouts[0] : workouts.at(-1)) ?? (month === now ? today : month + '-01');
}

type Row = { top: number; height: number; month: string; week?: Week };
export type GridLayout = {
  rows: Row[];
  height: number;
  dates: Map<string, Row>;
  starts: Map<string, number>;
};

// The same line budget drives text and row geometry, so no offscreen measurements
// are needed for a jump, even across several years of uneven weeks.
function units(text: string) {
  let total = 0;
  for (const char of text) total += char.charCodeAt(0) > 255 ? 1 : 0.61;
  return total;
}
const lines = (text: string, width: number, size: number) => units(text) * size > width ? 2 : 1;

export const maxSegments = 3;
export const cellWidth = (width: number) => (width - 8) / 7 - 2;
export const segmentHeight = (scale: number) => 13 * scale;
export function labelSize(text: string, width: number, scale: number) {
  // Up to five characters stay on one line. The label shrinks a little to fit them.
  const count = units(text) <= 5 ? 1 : lines(text, width - 2, 11.5 * scale);
  return { count, height: 6 + count * 14 * scale };
}
export function moveSize(move: WorkoutMove, width: number, scale: number, mode: GridMode) {
  const count = lines(move.name, width - 4, 10.5 * scale);
  const nameHeight = count * segmentHeight(scale);
  const parts = mode === 'detail' ? Math.min(move.segments?.length ?? 0, maxSegments) : 0;
  return { count, nameHeight, height: 6 + nameHeight + parts * (segmentHeight(scale) + 1) };
}

function dayHeight(day: CalendarDay | undefined, mode: GridMode, width: number, scale: number) {
  let height = mode === 'names' ? 50 : 54;
  for (const entry of day?.entries ?? []) {
    if (entry.kind === 'jump') {
      height += 7 + 16 * scale;
      continue;
    }
    height += 3 + labelSize(entry.text, width, scale).height;
    if (mode === 'names') continue;
    for (const move of entry.moves ?? []) {
      height += 3 + moveSize(move, width, scale, mode).height;
    }
  }
  return Math.ceil(height) + 1;
}

export function gridLayout(months: string[], days: CalendarDays, mode: GridMode, width: number, scale: number): GridLayout {
  const rows: Row[] = [];
  const starts = new Map<string, number>(), dates = new Map<string, Row>();
  const cell = cellWidth(width);
  let top = 0;
  for (const month of months) {
    const header = Math.ceil(19 + 28 * scale);
    rows.push({ top, height: header, month });
    top += header;
    starts.set(month, top);
    for (const week of monthWeeks(month)) {
      const height = Math.max(mode === 'names' ? 99 : 113,
        ...week.map(date => date ? dayHeight(days[date], mode, cell, scale) : 0));
      const row = { top, height, month, week };
      rows.push(row);
      for (const date of week) if (date) dates.set(date, row);
      top += height;
    }
  }
  return { rows, height: top, starts, dates };
}

export function rowAt(layout: GridLayout, y: number) {
  let low = 0, high = layout.rows.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (layout.rows[mid].top <= y) low = mid;
    else high = mid - 1;
  }
  return low;
}

export function anchoredOffset(before: GridLayout, after: GridLayout, offset: number, focalY: number) {
  const index = rowAt(before, offset + focalY);
  const old = before.rows[index];
  const start = after.starts.get(old.month);
  if (start === undefined) return 0;
  const target = old.week ? after.dates.get(old.week.find(day => day !== null)!)!.top : start - old.height;
  return Math.max(0, offset + target - old.top);
}

export function openingOffset(layout: GridLayout, month: string, today: string, height: number) {
  const start = layout.starts.get(month) ?? 0;
  const row = layout.dates.get(today);
  return row?.month === month ? Math.max(start, row.top + Math.min(0, row.height + 20 - height)) : start;
}

export function todayVisible(layout: GridLayout, today: string, offset: number, height: number) {
  const row = layout.dates.get(today);
  return !!row && row.top + 8 >= offset && row.top + 40 <= offset + height;
}

export function pinchMode(mode: GridMode, ratio: number): GridMode {
  const grid: GridMode[] = ['names', 'moves', 'detail'];
  const delta = ratio > 1.28 ? 1 : ratio < 0.78 ? -1 : 0;
  return grid[Math.max(0, Math.min(2, grid.indexOf(mode) + delta))];
}
