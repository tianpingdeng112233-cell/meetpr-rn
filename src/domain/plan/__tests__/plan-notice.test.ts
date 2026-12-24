import { expect, test } from '@jest/globals';
import { decidePlanNotice, type NoticePlan, type Position } from '../plan-notice';

const day = (week: number, slot: number, order = 0, date = '2026-12-30') =>
  ({ position: [week, slot, order] as Position, date });
const current: NoticePlan = { id: 'a', name: 'Strength', status: 'current', days: [day(1, 1), day(4, 6)] };
const next: NoticePlan = { ...current, id: 'b', status: 'upcoming', days: [day(1, 1)] };
const all = { a: [4, 6, 0], b: [1, 1, 0] };

test('upgrade or another phone with training history silently accepts every published plan', () => {
  expect(decidePlanNotice(null, [current, next], true)).toEqual({ record: all, notice: null });
});

test('no history introduces only the current plan and remembers the others, even after a restart', () => {
  const first = decidePlanNotice(null, [current, next], false);
  expect(first.record).toEqual({ b: [1, 1, 0] });
  expect(first.notice).toMatchObject({ kind: 'new', id: 'a', days: current.days });
  expect(decidePlanNotice(first.record, [current, next], false)).toEqual(first);
});

test('a new cycle precedes an extension, accepting the visible cycle alone leaves the merged extension', () => {
  const more = { ...current, days: [...current.days, day(6, 1), day(5, 3), day(5, 1)] };
  const saved: Record<string, Position> = { a: [4, 6, 0] };
  const result = decidePlanNotice(saved, [more, next], true);
  expect(result.notice).toMatchObject({ kind: 'new', id: 'b', status: 'upcoming' });
  const accepted = { ...result.record, b: result.notice!.last };
  expect(decidePlanNotice(accepted, [more, next], true).notice).toMatchObject({
    kind: 'extension', id: 'a', partial: false, days: [day(5, 1), day(5, 3), day(6, 1)],
  });
});

test('later slots within one W are partial, including a second workout on the same weekday', () => {
  const more = { ...current, days: [...current.days, day(4, 6, 1), day(4, 7)] };
  expect(decidePlanNotice({ a: [4, 6, 0] }, [more], true).notice)
    .toMatchObject({ partial: true, days: [day(4, 6, 1), day(4, 7)] });
  expect(decidePlanNotice({ a: [4, 6, 0] }, [{ ...more, days: [...more.days, day(5, 1)] }], true).notice?.partial).toBe(false);
});

test.each([
  ['coach edits the plan', { ...current, name: 'Revised' }],
  ['middle gap filled', { ...current, days: [...current.days, day(3, 1)] }],
  ['coach shifts dates', { ...current, days: [day(4, 6, 0, '2027-04-01')] }],
  ['athlete moves the last session earlier', { ...current, days: [day(4, 6, 0, '2026-12-01')] }],
] satisfies [string, NoticePlan][])('%s does not advance the receipt', (_, plan) => {
  expect(decidePlanNotice({ a: [4, 6, 0] }, [plan], false)).toEqual({ record: { a: [4, 6, 0] }, notice: null });
});

test('a deleted tail lowers the receipt so its replacement is announced', () => {
  const shortened = decidePlanNotice({ a: [4, 6, 0] }, [{ ...current, days: [day(1, 1)] }], true);
  expect(shortened).toEqual({ record: { a: [1, 1, 0] }, notice: null });
  expect(decidePlanNotice(shortened.record, [current], true).notice?.days).toEqual([day(4, 6)]);
});

test('finished and bypassed plans are silent, even when a coach extends them', () => {
  const past = { ...current, status: 'past' as const };
  expect(decidePlanNotice({}, [past], true).notice).toBeNull();
  expect(decidePlanNotice({ a: [1, 1, 0] }, [past], true).notice).toBeNull();
});

test('a recorded result or completion accepts all pending plans at once', () => {
  expect(decidePlanNotice({ a: [1, 1, 0] }, [current, next], true, { trained: true }))
    .toEqual({ record: all, notice: null });
});

test('dismiss only this content for this session, and show later saves merged with it', () => {
  const dismissed = { a: [4, 6, 0] as Position };
  expect(decidePlanNotice({}, [current], false, { dismissed })).toEqual({ record: {}, notice: null });
  const more = { ...current, days: [...current.days, day(5, 1)] };
  expect(decidePlanNotice({}, [more], false, { dismissed }).notice?.days).toEqual(more.days);
  expect(decidePlanNotice({}, [current], false).notice?.kind).toBe('new');
});

test('rebinding to the same coach can leave the first plan of this binding upcoming', () => {
  const result = decidePlanNotice(null, [next], false);
  expect(result.notice).toMatchObject({ id: 'b', kind: 'new', status: 'upcoming' });
});
