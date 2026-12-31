import type { PlanDetail } from '@/api/domains/plans';
import { cursorDay } from '@/domain/plan/sequence';

export function studentEmptyState(plan: PlanDetail | null | undefined) {
  if (!plan?.days.length) return { kind: 'first' as const };
  if (cursorDay(plan.days)) return null;
  const lastWeek = Math.max(...plan.days.map(day => day.week_number));
  // A skipped day was not trained. With nothing trained, fall back to the wording without a count.
  const trained = plan.days.filter(day => day.skip?.status !== 'approved');
  if (!trained.length) return { kind: 'first' as const };
  if (lastWeek < plan.plan_weeks) {
    const sessions = trained.filter(day => day.week_number === lastWeek).length;
    return sessions ? { kind: 'next' as const, week: lastWeek + 1, previousWeek: lastWeek, sessions } : { kind: 'first' as const };
  }
  return { kind: 'completed' as const, weeks: plan.plan_weeks };
}
