// Sequence within a plan never depends on the athlete's calendar dates.
export type Position = [week: number, dayOfWeek: number, sortOrder: number];
export type NoticeDay = { position: Position; date: string };
export type NoticePlan = { id: string; name: string; status: 'current' | 'upcoming' | 'past'; days: NoticeDay[] };
export type PlanReceipts = Record<string, Position>;

function compare(a: Position, b: Position) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export type PlanNotice = NoticePlan & { kind: 'new' | 'extension'; last: Position; partial: boolean };

export function decidePlanNotice(saved: PlanReceipts | null, plans: NoticePlan[], hasHistory: boolean,
  options: { trained?: boolean; dismissed?: PlanReceipts } = {}) {
  const record = { ...saved };
  const first = plans.find(plan => plan.status === 'current' && plan.days.length) ??
    plans.find(plan => plan.status === 'upcoming' && plan.days.length);
  let notice: PlanNotice | null = null;
  for (const plan of plans) {
    const days = [...plan.days].sort((a, b) => compare(a.position, b.position));
    const last = days.at(-1);
    if (!last) {
      delete record[plan.id];
      continue;
    }
    if (record[plan.id] && compare(last.position, record[plan.id]) < 0) record[plan.id] = last.position;
    if (options.trained || plan.status === 'past' || (!saved && (hasHistory || plan !== first))) {
      record[plan.id] = last.position;
      continue;
    }
    const dismissed = options.dismissed?.[plan.id];
    if (dismissed && compare(last.position, dismissed) <= 0) continue;
    const prior = record[plan.id];
    const added = prior ? days.filter(day => compare(day.position, prior) > 0) : days;
    if (!added.length || (notice && (notice.kind === 'new' || prior))) continue;
    notice = { ...plan, days: added, kind: prior ? 'extension' : 'new', last: last.position, partial: prior?.[0] === last.position[0] };
  }
  return { record, notice };
}
