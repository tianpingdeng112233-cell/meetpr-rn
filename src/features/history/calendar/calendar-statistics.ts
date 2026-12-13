import type { StudentVideo } from '@/api/domains/videos';
import type { E1RMSample } from '@/domain/e1rm';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { isoWeekStart } from '../model';
import { addUtcDays, utcDateText } from '../summary-model';
import type { Session } from './calendar-model';

export type Scope = 'month' | 'year';
type StatSession = Pick<Session, 'date' | 'status' | 'volume' | 'firstTime' | 'lastTime'>;
export type Change = { first: number | null; last: number | null; delta: number | null };

export function endOfMonth(date: string) {
  return utcDateText(new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)));
}

export function estimateChange(samples: readonly E1RMSample[], start: string, end: string): Change {
  const daily = new Map<string, number>();
  for (const sample of samples) {
    if (!Number.isFinite(sample.date.getTime()) || !Number.isFinite(sample.valueKg) || sample.valueKg <= 0) continue;
    const date = localDateText(sample.date);
    if (sample.winnerConfidence !== 'normal' || date < start || date > end) continue;
    daily.set(date, Math.max(daily.get(date) ?? 0, sample.valueKg));
  }
  const dates = [...daily.keys()].sort();
  const first = daily.get(dates[0]) ?? null;
  const last = dates.length < 2 ? null : daily.get(dates[dates.length - 1]) ?? null;
  return { first, last, delta: dates.length >= 2 && last != null && first != null ? last - first : null };
}

export function combinedChange(lifts: Change[]): Change {
  if (lifts.length !== 3 || lifts.some(lift => lift.first == null || lift.last == null || lift.delta == null)) {
    return { first: null, last: null, delta: null };
  }
  const sum = (key: keyof Change) => lifts.reduce((total, lift) => total + (lift[key] ?? 0), 0);
  return { first: sum('first'), last: sum('last'), delta: sum('delta') };
}

// The student video wall returns the latest 100 attachments with no cursor. A full wall cannot prove earlier totals.
const wallLimit = 100;
function uploadWindow(videos: readonly Pick<StudentVideo, 'id' | 'created_at'>[] | null) {
  if (!videos) return null;
  const dates = new Map<string, string>();
  for (const video of videos) {
    const stamp = new Date(video.created_at);
    if (!video.id || !Number.isFinite(stamp.getTime())) return null;
    const date = localDateText(stamp);
    if (!dates.has(video.id) || date < (dates.get(video.id) ?? date)) dates.set(video.id, date);
  }
  const sorted = [...dates.values()].sort();
  return { dates: sorted, cutoff: videos.length === wallLimit ? sorted[0] : null };
}

export function calendarStatistics(
  sessions: readonly StatSession[], videos: readonly Pick<StudentVideo, 'id' | 'created_at'>[] | null,
  date: string, scope: Scope, today: string,
) {
  const yearly = scope === 'year';
  const start = yearly ? date.slice(0, 4) + '-01-01' : date.slice(0, 7) + '-01';
  const limit = yearly ? date.slice(0, 4) + '-12-31' : endOfMonth(date);
  const end = limit < today ? limit : today;
  const records = sessions.filter(item => item.date >= start && item.date <= end && item.status !== 'pending');
  const uploads = uploadWindow(videos);
  function metrics(from: string, to: string) {
    let volume = 0;
    const completed = new Map<string, { first: number; last: number }>();
    for (const item of records) {
      if (item.date < from || item.date > to) continue;
      volume += item.volume;
      if (item.status !== 'complete' || item.firstTime == null || item.lastTime == null) continue;
      const prior = completed.get(item.date);
      completed.set(item.date, {
        first: Math.min(prior?.first ?? Infinity, item.firstTime),
        last: Math.max(prior?.last ?? -Infinity, item.lastTime),
      });
    }
    const spans = [...completed.values()].map(day => day.last - day.first).filter(span => span > 0);
    const average = spans.length ? Math.max(1, Math.round(spans.reduce((a, b) => a + b, 0) / spans.length / 60000)) : null;
    const videoLimited = uploads?.cutoff != null && from <= uploads.cutoff;
    const count = uploads?.dates.filter(date => date >= from && date <= to).length;
    const videoCount = count == null || (videoLimited && count === 0) ? null : count;
    return { start: from, end: to, volume, average, videoCount, videoLimited };
  }
  const totals = metrics(start, end);
  const groups: ReturnType<typeof metrics>[] = [];
  for (let from = start; from <= end;) {
    const last = yearly ? endOfMonth(from) : addUtcDays(isoWeekStart(from), 6);
    const to = last > end ? end : last;
    groups.push(metrics(from, to));
    from = addUtcDays(to, 1);
  }
  return { ...totals, groups, empty: !records.length && !totals.videoCount };
}
