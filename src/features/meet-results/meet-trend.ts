import type { MeetSummary } from '@/api/domains/meet-results';

type TrendMeet = Pick<MeetSummary, 'id' | 'name' | 'meet_date' | 'equipment' | 'total_kg' | 'gl_points'>;
export type TrendView = 'total' | 'gl';

export function meetTrend(meets: readonly TrendMeet[], requestedView: TrendView) {
  const raw = meets.filter(meet => meet.equipment === 'raw');
  const visible = raw.filter(meet => meet.total_kg !== null).length >= 2;
  const showSegments = visible && raw.filter(meet => meet.gl_points !== null).length >= 2;
  const view = showSegments ? requestedView : 'total';
  const points = raw.flatMap(meet => {
    const score = view === 'gl' ? meet.gl_points : meet.total_kg;
    return score !== null
      ? [{ id: meet.id, name: meet.name, date: meet.meet_date, value: Number(score) }]
      : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
  const best = points.reduce((winner, point) => point.value > winner.value ? point : winner, points[0]);
  return { points, view, visible, showSegments, scrollable: points.length > 5, bestId: best?.id };
}
