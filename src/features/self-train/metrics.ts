import type { LiftFamily } from '@/domain/e1rm/types';
import { mondayOf, offsetDate } from '@/domain/plan/week-strip';
import type { PrEntry } from '@/api/domains/self-train';
import { workoutDate, rolling, totals, type LiftPoints } from './calculations';
import { checked, durationMinutes, type Workout } from './engine';
import { estimates, records, successful, competitionFamily, type Catalog } from './history';

export const lifts = ['squat', 'bench', 'deadlift'] as const;
export type Metric = LiftFamily | 'total';
export type Point = { date: string; value: number };
type CachedStrength = { catalog: Catalog; entries: PrEntry[]; data: ReturnType<typeof buildStrength> };
const manual = new WeakMap<Workout[], CachedStrength>();
const calculated = new WeakMap<Workout[], CachedStrength>();
export function strength(list: Workout[], catalog: Catalog, entries: PrEntry[], pr: boolean) {
  const cache = pr ? manual : calculated;
  const cached = cache.get(list);
  if (cached && cached.catalog === catalog && (!pr || cached.entries === entries)) return cached.data;
  const data = buildStrength(list, catalog, entries, pr);
  cache.set(list, { catalog, entries, data });
  return data;
}
function buildStrength(list: Workout[], catalog: Catalog, entries: PrEntry[], pr: boolean) {
  const events = pr
    ? {
        squat: records(list, catalog, entries, 'squat').points,
        bench: records(list, catalog, entries, 'bench').points,
        deadlift: records(list, catalog, entries, 'deadlift').points,
      }
    : null;
  const points: LiftPoints = events ?? estimates(list, catalog);
  function at(date: string) {
    if (!events) return rolling(points, date);
    const current = (lift: LiftFamily) => events[lift].findLast(([d]) => d <= date)?.[1] ?? null;
    const squat = current('squat'),
      bench = current('bench'),
      deadlift = current('deadlift');
    return {
      date,
      squat,
      bench,
      deadlift,
      total: squat && bench && deadlift ? squat + bench + deadlift : null,
    };
  }
  function chart(key: Metric, today = workoutDate(), after = '') {
    const keys: readonly LiftFamily[] = key === 'total' ? lifts : [key];
    const dates = new Set(keys.flatMap(lift => points[lift].map(([date]) => String(date))));
    const series: Point[] = [];
    for (const date of [...dates].sort()) {
      if (date <= after || date > today) continue;
      const value = at(date)[key];
      if (value) series.push({ date, value });
    }
    const single = series.length < 2;
    const current = !pr && !dates.has(today) && at(today)[key];
    if (current) series.push({ date: today, value: current });
    return { series, single };
  }
  return { points, at, chart };
}

export function bestSets(list: Workout[], catalog: Catalog, lift: LiftFamily) {
  const best = new Map<number, Point>();
  for (const w of list)
    for (const e of w.exercises) {
      if (competitionFamily(catalog[e.exercise_id]) !== lift) continue;
      for (const s of e.sets.filter(successful)) {
        const old = best.get(s.reps!);
        if (!old || s.weight_kg! > old.value)
          best.set(s.reps!, { date: w.workout_date, value: s.weight_kg! });
      }
    }
  return [...best.entries()].sort(([a], [b]) => a - b);
}

export function summary(list: Workout[]) {
  const times = list.map(durationMinutes).filter((n): n is number => n !== null);
  return {
    volume: Math.round(totals(list.flatMap(checked)).volume),
    count: list.length,
    average: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
  };
}
export function periodStats(
  list: Workout[],
  points: LiftPoints,
  month: string,
  annual: boolean,
  today: string,
) {
  const prefix = annual ? month.slice(0, 4) : month;
  const items = list.filter((w) => w.workout_date.startsWith(prefix));
  const changes: { key: Metric; first: number | null; last: number | null }[] = lifts.map((lift) => {
    const values = points[lift]
      .filter(([day]) => String(day).startsWith(prefix))
      .map(([day]) => rolling(points, String(day))[lift]);
    return {
      key: lift,
      first: values[0] ?? null,
      last: values.length > 1 ? values[values.length - 1] : null,
    };
  });
  let first: number | null = null,
    last: number | null = null;
  for (
    let date = annual ? prefix + '-01-01' : prefix + '-01';
    date.startsWith(prefix) && date <= today;
    date = offsetDate(date, 1)
  ) {
    const { total } = rolling(points, date);
    if (total !== null) {
      first ??= total;
      last = total;
    }
  }
  changes.push({ key: 'total', first, last });
  const rows = [];
  if (annual) {
    for (let m = 1; m <= 12; m++) {
      const data = items.filter((w) => Number(w.workout_date.slice(5, 7)) === m);
      if (data.length) rows.push({ period: String(m), ...summary(data) });
    }
  } else {
    for (let start = month + '-01'; start.startsWith(month) && start <= today;) {
      let end = offsetDate(mondayOf(start), 6);
      if (!end.startsWith(month)) end = offsetDate(end, -Number(end.slice(-2)));
      rows.push({
        period: Number(start.slice(-2)) + '–' + Number(end.slice(-2)),
        ...summary(items.filter((w) => w.workout_date >= start && w.workout_date <= end)),
      });
      start = offsetDate(end, 1);
    }
  }
  return { ...summary(items), changes, rows };
}
