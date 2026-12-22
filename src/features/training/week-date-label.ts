import { getLocale } from '@/i18n';

export function weekDateLabel(date: string, weekdayOnly = false) {
  const value = new Date(date + 'T00:00:00Z');
  const locale = getLocale();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(value);
  if (weekdayOnly) return weekday;
  const short = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
  return weekday + ' ' + short.format(value);
}
