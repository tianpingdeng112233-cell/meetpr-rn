import { expect, test } from '@jest/globals';
import type { MeetSummary } from '@/api/domains/meet-results';
import { bestMeet, meetTrend } from '../meet-trend';

function meet(id: string, day: string, total: string | null, gl: string | null, equipment: MeetSummary['equipment'] = 'raw'): MeetSummary {
  return { id, name: id, meet_date: day, total_kg: total, gl_points: gl, equipment, federation: 'IPF',
    weight_class: '76', place: null, entry_mode: 'best', squat_best_kg: null, bench_best_kg: null,
    deadlift_best_kg: null, is_total_pr: false };
}

const meets = [
  meet('recent', '2026-12-05', '512.50', '98'),
  meet('equipped', '2026-09-08', '600', '120', 'equipped'),
  meet('first', '2025-01-03', '480.00', '99.10'),
  meet('tie', '2026-03-22', '512.50', null),
  meet('no total', '2025-11-02', null, null),
];

test('best meet prefers the highest raw total to a higher equipped total and breaks ties by earliest date', () => {
  expect(bestMeet(meets)?.id).toBe('tie');
});

test('best meet falls back to the earliest highest equipped total when no raw meet has a total', () => {
  const items = [
    meet('lighter', '2025-02-01', '990', null, 'equipped'),
    meet('later', '2026-02-01', '1000', null, 'equipped'),
    meet('earlier', '2025-12-03', '1000.00', null, 'equipped'),
    meet('raw', '2026-12-08', null, null),
  ];
  expect(bestMeet(items)?.id).toBe('earlier');
});

test('best meet is null for an empty list or when neither equipment has a total', () => {
  expect(bestMeet([])).toBeNull();
  expect(bestMeet([meet('raw', '2026-10-02', null, null), meet('equipped', '2026-04-10', null, null, 'equipped')])).toBeNull();
});

test('total includes scored raw meets in date order and highlights the earliest tied maximum', () => {
  const trend = meetTrend(meets, 'total');
  expect(trend.visible).toBe(true);
  expect(trend.points.map(p => [p.id, p.value])).toEqual([['first', 480], ['tie', 512.5], ['recent', 512.5]]);
  expect(trend.bestId).toBe('tie');
});

test('GL skips missing scores and highlights its own maximum', () => {
  const trend = meetTrend(meets, 'gl');
  expect(trend.showSegments).toBe(true);
  expect(trend.points.map(p => [p.id, p.value])).toEqual([['first', 99.1], ['recent', 98]]);
  expect(trend.bestId).toBe('first');
});

test('losing GL eligibility falls back to total, and fewer than two raw totals hides the card', () => {
  const partial = meetTrend([meets[0], meets[1], meets[3]], 'gl');
  expect(partial.showSegments).toBe(false);
  expect(partial.visible).toBe(true);
  expect(partial.view).toBe('total');
  expect(partial.points.map(p => p.id)).toEqual(['tie', 'recent']);
  for (const items of [[], [meets[1]], [meets[0], meets[1], meets[4]]]) {
    expect(meetTrend(items, 'total').visible).toBe(false);
  }
});

test('scrolling starts at six eligible points in the displayed view', () => {
  const six = Array.from({ length: 6 }, (_, i) => meet(String(i), '2026-03-22', '480', i === 0 ? null : '90'));
  expect(meetTrend(six, 'total').scrollable).toBe(true);
  expect(meetTrend(six, 'gl').scrollable).toBe(false);
});

test('each event has its own PR and only three-lift enters either trend', () => {
  const bench = { ...meet('bench', '2026-12-10', null, null), event: 'bench' as const, result_kg: '105', result_gl: '80.87' };
  const deadlift = { ...meet('dead', '2026-12-11', null, null, 'equipped'), event: 'deadlift' as const, result_kg: '210' };
  const singles = [
    { ...bench, id: 'later', meet_date: '2026-12-11' }, bench,
    { ...bench, id: 'geared', equipment: 'equipped' as const, result_kg: '125' },
    { ...deadlift, id: 'failed', equipment: 'raw' as const, result_kg: null }, deadlift,
  ];
  const mixed = [...meets, ...singles];
  expect(bestMeet(mixed, 'bench')?.id).toBe('bench');
  expect(bestMeet(mixed, 'deadlift')?.id).toBe('dead');
  expect(bestMeet(mixed)?.id).toBe('tie');
  expect(bestMeet(singles)).toBeNull();
  for (const view of ['total', 'gl'] as const) {
    // Even a populated legacy score column must not admit a single-lift event.
    const rows = singles.map(m => ({ ...m, total_kg: m.result_kg, gl_points: '99' }));
    expect(meetTrend(rows, view).visible).toBe(false);
    expect(meetTrend([...meets, ...rows], view)).toEqual(meetTrend(meets, view));
  }
});
