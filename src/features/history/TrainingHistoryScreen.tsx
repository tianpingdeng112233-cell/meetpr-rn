import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { useSessionStore } from '@/api/session';
import { AnalyticsEvent, track } from '@/analytics';
import { Screen } from '@/design';
import { t } from '@/i18n';
import { TrainingCalendar } from './calendar/TrainingCalendar';
import { ProgressPageHeader } from './ProgressPageHeader';
import { ProgressLoadState } from './ProgressLoadState';
import { useHistoryViewModel } from './use-history';

export function TrainingHistoryScreen() {
  const router = useRouter();
  const studentId = useSessionStore(state => state.user?.id ?? '');
  const vm = useHistoryViewModel(studentId, { includeWeeks: false });
  useFocusEffect(useCallback(() => { if (vm.state.status === 'loaded') void track(AnalyticsEvent.ProgressViewed, { tab: 'history' }); }, [vm.state.status]));
  if (vm.state.status === 'loaded') return <TrainingCalendar key={studentId} data={vm.state} studentId={studentId} onBack={() => router.back()} />;
  return <Screen edges={['top', 'left', 'right']}>
    <ProgressPageHeader title={t('student.e1rmSourceHistory')} onBack={() => router.back()} />
    <ProgressLoadState failed={vm.state.status === 'error'} onRetry={() => void vm.reload()} />
  </Screen>;
}
