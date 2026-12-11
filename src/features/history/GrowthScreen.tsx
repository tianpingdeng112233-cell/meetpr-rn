import { localDateText } from '@/domain/plan/workout-date-policy';
import { MeetGrowthRow } from '@/features/meet-results/MeetEntries';
import { meetListKey } from '@/api/domains/meet-results';
import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { AppState, RefreshControl, ScrollView, Text, View } from 'react-native';
import { ApiError } from '@/api/client';
import { bodyWeightKeys, useBodyWeights } from '@/api/domains/body-weights';
import { bodyWeightRowValue } from './body-weight-model';
import { feedbackKeys } from '@/api/domains';
import { useSessionStore } from '@/api/session';
import { AnalyticsScreen, screen } from '@/analytics';
import { AppButton, Screen, font, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import { GrowthScreenHeader } from './GrowthScreenHeader';
import { ProgressMenuRow } from './ProgressMenuRow';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { growthRowsLocked, progressRowValues } from './model';
import { useHistoryViewModel } from './use-history';

export function GrowthScreen() {
  const shell = useUnboundShell();
  const colors = useColors();
  const user = useSessionStore(state => state.user);
  const studentId = user?.id ?? '';
  const [today, setToday] = useState(() => localDateText(new Date()));
  const router = useRouter();
  const client = useQueryClient();
  const vm = useHistoryViewModel(studentId);
  const weights = useBodyWeights(studentId);
  const missingWeights = weights.error instanceof ApiError && weights.error.status === 404;
  const weightValue = missingWeights ? '—' : weights.isPending || weights.isError ? '' : bodyWeightRowValue(weights.data.records);
  const refresh = () => Promise.all([vm.refresh(), weights.refetch(), client.invalidateQueries({ queryKey: meetListKey(studentId) })]);
  const reload = () => Promise.all([vm.reload(), weights.refetch(), client.invalidateQueries({ queryKey: meetListKey(studentId) })]);
  useFocusEffect(useCallback(() => {
    void screen(AnalyticsScreen.ProgressHistory);
    if (studentId) {
      void client.invalidateQueries({ queryKey: meetListKey(studentId) });
      if (!shell) void client.invalidateQueries({ queryKey: feedbackKeys.list(studentId) });
      void client.invalidateQueries({ queryKey: bodyWeightKeys.list(studentId) });
    }
    let timer: ReturnType<typeof setTimeout>;
    const updateDay = () => {
      clearTimeout(timer);
      const now = new Date();
      setToday(localDateText(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(updateDay, midnight.getTime() - now.getTime());
    };
    updateDay();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') updateDay(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [client, studentId, shell]));
  const values = vm.state.status === 'loaded' ? progressRowValues(vm.state) : null;
  const locked = Boolean(shell && vm.recordCount != null && growthRowsLocked(vm.recordCount));
  const historyRows = [
    { id: 'e1rm', title: t('student.progressMenu.e1rm'), locked, value: locked ? '' : values?.e1rm ?? '', icon: 'chart-line', onPress: () => router.push('/progress/e1rm') },
    { id: 'history', title: t('student.e1rmSourceHistory'), locked, value: locked ? '' : values?.history ?? '', icon: 'clock-outline', onPress: () => router.push('/training-history') },
    { id: 'intensity', title: t('student.progressMenu.intensity'), locked, value: locked ? '' : values?.intensity ?? '', icon: 'chart-bar', onPress: () => router.push('/progress/intensity') },
  ] as const;
  const weightRow = { id: 'body-weight', title: t('student.dashboardProfileMetricsView.copy001'), value: weightValue, icon: 'scale-bathroom', onPress: () => router.navigate('/(student)/body-weight') } as const;
  const rpeRow = { id: 'rpe-table', title: t('rpeTable.title'), value: '', icon: 'table', onPress: () => router.push('/progress/rpe-table') } as const;
  const calculator = { id: 'calculator', title: t('shell.calculator'), value: '', icon: 'calculator', onPress: () => router.push('/progress/calculator') } as const;
  const rows = shell ? [weightRow, rpeRow, calculator, ...historyRows]
    : [historyRows[0], historyRows[1], weightRow, historyRows[2], rpeRow, ...(user?.role === 'coached_student' ? [calculator] : [])];
  return <Screen edges={['top', 'left', 'right']}>
    <ScrollView contentContainerStyle={{ gap: spacing.space3, paddingHorizontal: spacing.pageHorizontal, paddingTop: spacing.space2, paddingBottom: spacing.point28 }} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={vm.isRefreshing || weights.isRefetching} onRefresh={() => void refresh()} tintColor={colors.gold500} />}>
      <GrowthScreenHeader />
      <MeetGrowthRow studentId={studentId} today={today} />
      {rows.map(({ id, ...row }) => <ProgressMenuRow key={id} {...row} />)}
      {vm.state.status === 'error' || weights.isError ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.space2 }}>
        <Text style={{ ...font.body(14), color: colors.textSecondary }}>{t('student.trainingHistoryView.copy022')}</Text>
        <AppButton label={t('student.trainingHistoryView.copy023')} onPress={() => void reload()} />
      </View> : null}
    </ScrollView>
  </Screen>;
}
