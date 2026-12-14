import { expect, test } from '@jest/globals';
import type { E1RMSample } from '@/domain/e1rm';
import { calendarStatistics, combinedChange, estimateChange } from '../calendar/calendar-statistics';

function sample(day: number, valueKg: number, low = false): E1RMSample {
  return { date: new Date(2026, 11, day, 12), sampleId: String(valueKg), winnerPointId: String(day),
    valueKg, winnerOrigin: 'logged', winnerConfidence: low ? 'low' : 'normal' };
}

test('e1RM needs two independent trusted dates and compares the best eligible value per date', () => {
  const series = [sample(1, 155), sample(1, 150), sample(2, 90), sample(3, 200, true), sample(3, 160), sample(12, 180)];
  expect(estimateChange(series, '2026-12-01', '2026-12-11')).toEqual({ first: 155, last: 160, delta: 5 });
  expect(estimateChange(series, '2026-12-01', '2026-12-01').delta).toBeNull();
});

test('completed-day average coalesces duplicate dates, excludes missing times and counts unique videos on their upload date', () => {
  const start = Date.parse('2026-12-01T08:00:00Z');
  const sessions = [
    { date: '2026-12-01', status: 'complete', volume: 220, firstTime: start, lastTime: start + 1800000 },
    { date: '2026-12-01', status: 'complete', volume: 10, firstTime: start + 1800000, lastTime: start + 3600000 },
    { date: '2026-12-05', status: 'complete', volume: 500 },
    { date: '2026-12-08', status: 'active', volume: 50, firstTime: start, lastTime: start + 1800000 },
    { date: '2026-12-09', status: 'pending', volume: 999 },
    { date: '2026-11-14', status: 'complete', volume: 100 },
  ] as const;
  const videos = ['01', '01', '08', '23'].map(day => ({ id: day, created_at: '2026-12-' + day + 'T11:00:00Z' }));
  const stats = calendarStatistics(sessions, videos, '2026-12-01', 'month', '2026-12-09');
  expect(stats).toMatchObject({ volume: 780, average: 60, videoCount: 2, empty: false });
  expect(stats.groups).toMatchObject([{ start: '2026-12-01', end: '2026-12-06', volume: 730, videoCount: 1 },
    { start: '2026-12-07', end: '2026-12-09', volume: 50, average: null, videoCount: 1 }]);
  const year = calendarStatistics(sessions, videos, '2026-12-01', 'year', '2026-12-09');
  expect(year.groups).toHaveLength(12);
  expect(year.volume).toBe(880);
  expect(calendarStatistics(sessions, null, '2027-12-01', 'month', '2026-12-09')).toMatchObject({ empty: true, videoCount: null });
});

test('one day does not supply a last measurement, and total needs three independently comparable lifts', () => {
  const one = estimateChange([sample(1, 130), sample(1, 140)], '2026-12-01', '2026-12-31');
  const two = estimateChange([sample(1, 140), sample(3, 135)], '2026-12-01', '2026-12-31');
  expect(one).toEqual({ first: 140, last: null, delta: null });
  expect(combinedChange([one, two, two])).toEqual({ first: null, last: null, delta: null });
  expect(combinedChange([two, two])).toEqual({ first: null, last: null, delta: null });
  expect(combinedChange([two, two, two])).toEqual({ first: 420, last: 405, delta: -15 });
});

test('limited upload wall distinguishes older unknown totals, lower bounds, complete weeks, full data and unavailable video feed', () => {
  const uploads = Array.from({ length: 100 }, (_, i) => ({ id: 'file-' + i,
    created_at: new Date(2026, 11, i === 99 ? 4 : 10, 4).toISOString() }));
  const month = calendarStatistics([], uploads, '2026-12-10', 'month', '2026-12-13');
  expect(month).toMatchObject({ videoCount: 100, videoLimited: true });
  expect(month.groups).toMatchObject([{ videoCount: 1, videoLimited: true }, { videoCount: 99, videoLimited: false }]);
  const older = calendarStatistics([], uploads, '2026-11-10', 'month', '2026-12-13');
  expect(older).toMatchObject({ videoCount: null, videoLimited: true });
  const year = calendarStatistics([], uploads, '2026-11-10', 'year', '2026-12-13');
  expect(year.groups[0]).toMatchObject({ videoCount: null, videoLimited: true });
  expect(calendarStatistics([], uploads.slice(0, 99), '2026-11-10', 'month', '2026-12-13'))
    .toMatchObject({ videoCount: 0, videoLimited: false });
  expect(calendarStatistics([], uploads.concat(uploads[0]), '2026-12-10', 'month', '2026-12-13'))
    .toMatchObject({ videoCount: 100, videoLimited: false });
  expect(calendarStatistics([], null, '2026-12-10', 'month', '2026-12-13').videoCount).toBeNull();
});

test('malformed sample dates, nonpositive estimates and invalid upload timestamps do not create false precise numbers', () => {
  const samples = [sample(2, 130), sample(3, Number.NaN), sample(4, -1), { ...sample(6, 140), date: new Date('bad') }];
  expect(estimateChange(samples, '2026-12-01', '2026-12-31')).toEqual({ first: 130, last: null, delta: null });
  expect(calendarStatistics([], [{ id: 'bad', created_at: 'unknown' }], '2026-12-10', 'month', '2026-12-13').videoCount).toBeNull();
});
