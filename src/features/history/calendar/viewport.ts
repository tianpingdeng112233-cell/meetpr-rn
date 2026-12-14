import { isoWeekStart } from '../model';
import { addUtcDays, utcDayDistance } from '../summary-model';
import { endOfMonth } from './calendar-statistics';

const epoch = '1970-01-05'; // Monday at midnight UTC. Calendar days are not elapsed local hours.
const focusScale = 7 * 0.82;
const mediumScale = 7 / 3.24;
const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

export type Camera = { scale: number; column: number; week: number; rows: number };
export type Size = { width: number; height: number };
export type Pointer = { x: number; y: number; gap: number };

export function calendarCamera(date: string, focused: boolean): Camera {
  const start = isoWeekStart(date.slice(0, 7) + '-01');
  const rows = 1 + utcDayDistance(start, isoWeekStart(endOfMonth(date))) / 7;
  if (!focused) return { scale: 1, column: 3.5, week: utcDayDistance(epoch, start) / 7 + rows / 2, rows };
  const monday = isoWeekStart(date);
  return { scale: focusScale, column: utcDayDistance(monday, date) + 0.5, week: utcDayDistance(epoch, monday) / 7 + 0.5, rows };
}

export function dateAt(week: number, column: number) {
  return addUtcDays(epoch, Math.floor(week) * 7 + Math.floor(column));
}

export function centerDate(camera: Camera) {
  return dateAt(camera.week, camera.column);
}

export function geometry(camera: Camera, size: Size) {
  const width = size.width * camera.scale / 7;
  const compact = camera.scale === 1 || width < 85;
  const header = compact ? 32 : width < 185 ? 46 : 56;
  const body = size.height - header;
  const near = clamp((camera.scale - 1) / (mediumScale - 1), 0, 1);
  const far = clamp((camera.scale - mediumScale) / (focusScale - mediumScale), 0, 1);
  const fit = Math.max(100, body / camera.rows);
  const mid = Math.max(148, body / 3.32);
  const height = fit * (1 - near) + mid * (near - far) + body * 0.807 * far + Math.max(0, camera.scale - focusScale) * 64;
  return { width, height, compact, header, body, left: size.width / 2 - camera.column * width, top: body / 2 - camera.week * height };
}

/** Keep the original date and point under the moving fingers when the scale or header changes. */
export function moveCamera(camera: Camera, size: Size, start: Pointer, now: Pointer): Camera {
  const scale = clamp(camera.scale * (start.gap && now.gap ? now.gap / start.gap : 1), 1, 9.5);
  const before = geometry(camera, size);
  const after = geometry({ ...camera, scale }, size);
  const x = (start.x - before.left) / before.width + (size.width / 2 - now.x) / after.width;
  const y = (start.y - before.header - before.top) / before.height + (after.body / 2 + after.header - now.y) / after.height;
  const half = Math.max(0.5, (size.width / after.width) / 2 - (scale > 4 ? 0.12 : 0));
  return { ...camera, scale, column: clamp(x, half, 7 - half), week: clamp(y, 0.5, 6782.5) };
}
