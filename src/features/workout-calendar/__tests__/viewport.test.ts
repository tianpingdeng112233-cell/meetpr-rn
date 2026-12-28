import { expect, test } from '@jest/globals';
import { gridLayout, anchoredOffset, openingOffset, todayVisible, pinchMode, monthsBetween, monthWeeks, defaultDay, cellWidth, labelSize } from '../viewport';

test('local calendar month boundaries include leap day and split a Monday week at New Year', () => {
  const months = monthsBetween('2027-12', '2028-02');
  expect(months).toEqual(['2027-12', '2028-01', '2028-02']);
  expect(monthWeeks(months[1])[0]).toEqual([null, null, null, null, null, '2028-01-01', '2028-01-02']);
  expect(monthWeeks(months[2]).flat().filter(Boolean).at(-1)).toBe('2028-02-29');
});

test('list defaults to today or the nearest workout, ignoring jumps and future days this month', () => {
  const label = { entries: [{ kind: 'label', text: 'A', style: 'solid' }] } as const;
  const days = {
    '2026-12-10': label, '2026-12-24': label, '2026-12-28': label,
    '2026-12-26': { entries: [{ kind: 'jump', text: '24' }] },
  } as const;
  expect(defaultDay('2026-12', '2026-12-27', days)).toBe('2026-12-24');
  expect(defaultDay('2026-12', '2026-11-30', days)).toBe('2026-12-10');
  expect(defaultDay('2026-12', '2027-01-02', days)).toBe('2026-12-28');
  expect(defaultDay('2026-12', '2026-12-24', days)).toBe('2026-12-24');
});

test('zoom preserves the touched week top even when preceding weeks expand by different amounts', () => {
  const months = monthsBetween('2026-11', '2027-01');
  const moves = [{ name: 'Bench', segments: [{ setsReps: '3×5', weight: '140' }] }];
  const entry = { kind: 'label', text: 'W1D1', style: 'solid', moves } as const;
  const days = { '2026-12-28': { entries: [entry, entry, entry] } };
  const a = gridLayout(months, days, 'names', 390, 1);
  const b = gridLayout(months, days, 'detail', 390, 1);
  const before = a.rows.find(row => row.week?.includes('2027-01-01'))!;
  const after = b.rows.find(row => row.week?.includes('2027-01-01'))!;
  const offset = anchoredOffset(a, b, before.top - 160, 201);
  expect(after.top - offset).toBe(160);
  expect(anchoredOffset(b, a, offset, 201)).toBe(before.top - 160);
  expect(pinchMode('names', 1.3)).toBe('moves');
  expect(pinchMode('detail', 0.76)).toBe('moves');
  expect(pinchMode('moves', 1.2)).toBe('moves');
});

test('month jump and opening keep today visible, the Today button tracks its circle, not the month', () => {
  const layout = gridLayout(monthsBetween('2024-01', '2027-01'), {}, 'detail', 390, 1);
  const today = '2026-12-30';
  const start = openingOffset(layout, '2026-12', today, 300);
  expect(todayVisible(layout, today, start, 300)).toBe(true);
  expect(todayVisible(layout, today, openingOffset(layout, '2026-11', today, 300), 300)).toBe(false);
  expect(todayVisible(layout, today, start + 300, 300)).toBe(false);
});

test('when a pinch starts on a month heading the new layout still has a valid offset if the range changes', () => {
  const original = gridLayout(['2026-11', '2026-12'], {}, 'names', 390, 1);
  const cropped = gridLayout(['2026-12'], {}, 'moves', 390, 1);
  expect(anchoredOffset(original, cropped, 0, 10)).toBe(0);
});

test('a workout name of five characters keeps to one line at every width and text size', () => {
  for (const width of [360, 393, 430]) for (const scale of [1, 1.3]) {
    expect(labelSize('深蹲卧推日', cellWidth(width), scale)).toEqual({ count: 1, height: 6 + 14 * scale });
  }
  expect(labelSize('深蹲卧推辅助日', cellWidth(393), 1).count).toBe(2);
});
