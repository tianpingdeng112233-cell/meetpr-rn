import type { MeetSummary } from '@/api/domains/meet-results';

type TrendMeet = Pick<MeetSummary, 'id' | 'name' | 'meet_date' | 'equipment' | 'total_kg' | 'gl_points'>;
export type TrendView = 'total' | 'gl';

export function bestMeet(meets: readonly MeetSummary[]): MeetSummary | null {
  const scored = meets.filter(meet => meet.total_kg !== null);
  const raw = scored.filter(meet => meet.equipment === 'raw');
  const candidates = raw.length ? raw : scored;
  let best: MeetSummary | null = null;
  for (const meet of candidates) {
    const total = Number(meet.total_kg);
    if (!best || total > Number(best.total_kg) ||
        (total === Number(best.total_kg) && meet.meet_date < best.meet_date)) {
      best = meet;
    }
  }
  return best;
}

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
