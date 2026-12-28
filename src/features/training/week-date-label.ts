import { daysBetween, mondayOf } from '@/domain/plan/week-strip';
import { getLocale, t } from '@/i18n';

// Reuse the locale's formatters across calendar cells.
function formatters(locale: string) {
  return {
    locale,
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }),
    short: new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric', timeZone: 'UTC' }),
  };
}
let cached: ReturnType<typeof formatters> | undefined;

export function weekDateLabel(date: string, weekdayOnly: boolean | 'date' = false) {
  const value = new Date(date + 'T00:00:00Z');
  const locale = getLocale();
  if (cached?.locale !== locale) cached = formatters(locale);
  if (weekdayOnly === 'date') return cached.short.format(value);
  const weekday = cached.weekday.format(value);
  return weekdayOnly ? weekday : weekday + ' ' + cached.short.format(value);
}

export function weekMoveLabel(from: string, to: string) {
  const before = mondayOf(from);
  const after = mondayOf(to);
  if (Math.abs(daysBetween(before, after)) > 7) return weekDateLabel(from) + ' → ' + weekDateLabel(to);
  const weekday = weekDateLabel(to, true);
  const target = before === after ? weekday : t(before < after ? 'weekDates.next' : 'weekDates.previous', [weekday]);
  return weekDateLabel(from, true) + ' → ' + target;
}
