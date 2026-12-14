import { expect, test } from '@jest/globals';
import { calendarCamera, centerDate, geometry, moveCamera } from '../calendar/viewport';

const size = { width: 390, height: 720 };
test('one active day centered with visible adjacent edges, overview fits all six calendar rows', () => {
  const active = calendarCamera('2026-12-11', true);
  const single = geometry(active, size);
  expect(centerDate(active)).toBe('2026-12-11');
  expect(single.width).toBeCloseTo(390 * 0.82);
  expect(single.height).toBeCloseTo((720 - single.header) * 0.807);
  const overview = calendarCamera('2026-11-01', false);
  const frame = geometry(overview, size);
  expect(frame.width * 7).toBeCloseTo(390);
  expect(frame.height * 6 + frame.header).toBeCloseTo(720);
  expect(frame.compact).toBe(true);
  expect(centerDate(overview).slice(0, 7)).toBe('2026-11');
});

test('vertical pan crosses month and year, horizontal pan reaches Monday, pinch clamps to seven columns', () => {
  const camera = calendarCamera('2026-12-25', true);
  const { width, height } = geometry(camera, size);
  const moved = moveCamera(camera, size, { x: 0, y: 0, gap: 0 }, { x: 4 * width, y: -2 * height, gap: 0 });
  expect(centerDate(moved)).toBe('2027-01-04');
  const fit = moveCamera(camera, size, { x: 195, y: 360, gap: 200 }, { x: 195, y: 360, gap: 5 });
  expect(fit.scale).toBe(1);
  expect(fit.column).toBe(3.5);
});
