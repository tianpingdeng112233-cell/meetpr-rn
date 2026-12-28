import type { MeetSummary } from '@/api/domains/meet-results';
import { singleLift, type MeetEvent } from '@/domain/meet/event';

type TrendMeet = Pick<MeetSummary, 'id' | 'name' | 'meet_date' | 'equipment' | 'total_kg' | 'gl_points' | 'event'>;
export type TrendView = 'total' | 'gl';

export function resultKg(meet: MeetSummary) {
  return singleLift(meet.event) ? meet.result_kg ?? null : meet.total_kg;
}

export function resultGl(meet: MeetSummary) {
  if (meet.event === 'deadlift' || resultKg(meet) === null) return null;
  return meet.event === 'bench' ? meet.result_gl ?? null : meet.gl_points;
}

export function bestMeet(meets: readonly MeetSummary[], event: MeetEvent = 'three_lift'): MeetSummary | null {
  const scored = meets.filter(meet => (meet.event ?? 'three_lift') === event && resultKg(meet) !== null);
  const raw = scored.filter(meet => meet.equipment === 'raw');
  const candidates = raw.length ? raw : scored;
  let best: MeetSummary | null = null;
  for (const meet of candidates) {
    const score = Number(resultKg(meet));
    if (!best || score > Number(resultKg(best)) ||
        (score === Number(resultKg(best)) && meet.meet_date < best.meet_date)) {
      best = meet;
    }
  }
  return best;
}

export function meetBests(meets: readonly MeetSummary[]) {
  const total = bestMeet(meets);
  const singles = (['bench', 'deadlift'] as const).flatMap(lift => {
    const meet = bestMeet(meets, lift);
    return meet ? [{ lift, meet }] : [];
  });
  const prIds = new Set(singles.map(({ meet }) => meet.id));
  if (total) prIds.add(total.id);
  return { total, featuredSingles: total ? [] : singles, prIds };
}

export function meetTrend(meets: readonly TrendMeet[], requestedView: TrendView) {
  const raw = meets.filter(meet => meet.equipment === 'raw' && (meet.event ?? 'three_lift') === 'three_lift');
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
