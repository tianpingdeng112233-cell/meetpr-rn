import { AnalyticsScreen, screen } from '@/analytics';

export function trackTrainingTabVisit() {
  return screen(AnalyticsScreen.TodayWorkout);
}
