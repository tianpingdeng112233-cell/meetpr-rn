import { expect, test } from '@jest/globals';
import { day, plan } from '@/domain/plan/test-fixtures';
import { studentEmptyState } from '../student-empty-state';
test('training distinguishes first plan, next unpublished week, and whole plan completion', () => {
  expect(studentEmptyState(null)).toEqual({ kind: 'first' });
  expect(studentEmptyState(plan([day('d')]))).toBeNull();
  const days = [day('a', { week_number: 3, completed_at: '2026-11-09T10:00:00Z' }), day('b', { week_number: 3, completed_at: '2026-11-09T11:00:00Z' })];
  expect(studentEmptyState(plan(days, { plan_weeks: 8 }))).toEqual({ kind: 'next', week: 4, previousWeek: 3, sessions: 2 });
  expect(studentEmptyState(plan(days, { plan_weeks: 3 }))).toEqual({ kind: 'completed', weeks: 3 });
});

test('147 the empty state counts only sessions that were trained', () => {
  const done = (id: string) => day(id, { week_number: 1, completed_at: '2026-12-21T10:00:00Z' });
  const skipped = day('c', { week_number: 1, skip: { id: '10000000-0000-4000-8000-000000000001', status: 'approved', reason: 'away',
    requested_at: '2026-12-30T10:00:00Z', decided_at: '2026-12-30T11:00:00Z' } });
  expect(studentEmptyState(plan([done('a'), done('b'), skipped], { plan_weeks: 4 })))
    .toEqual({ kind: 'next', week: 2, previousWeek: 1, sessions: 2 });
  expect(studentEmptyState(plan([skipped], { plan_weeks: 4 }))).toEqual({ kind: 'first' });
  expect(studentEmptyState(plan([skipped], { plan_weeks: 1 }))).toEqual({ kind: 'first' });
});
