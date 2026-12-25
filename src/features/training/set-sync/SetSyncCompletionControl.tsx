import { Text, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { AppButton, font, fontMetrics, radius, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import { FinishWorkoutButton } from '../FinishWorkoutButton';
import type { SetProgress } from '../exercise-progress';
import type { SetCompletionState } from './completion';

export function SetSyncCompletionControl({ state, disabled, onComplete, progress, finishing, keepProgress }: {
  state: SetCompletionState; disabled?: boolean; onComplete: () => void; progress?: SetProgress; finishing?: boolean; keepProgress?: boolean;
}) {
  const colors = useColors();
  if (state === 'failed') return <View style={{ gap: spacing.sm }}>
    <View style={{ padding: spacing.md, borderRadius: radius.control, backgroundColor: colors.failureSoft, flexDirection: 'row', gap: spacing.sm }}>
      <MaterialCommunityIcons name="alert-outline" size={spacing.lg} color={colors.failure} />
      <View style={{ flex: 1, gap: spacing.xs }}><Text style={{ ...font.body(fontMetrics.size15, 'bold'), color: colors.failure }}>{t('student.setSync.failedTitle')}</Text>
        <Text style={{ ...font.body(fontMetrics.size13), color: colors.textSecondary }}>{t('student.setSync.failedBody')}</Text></View>
    </View>
    <AppButton label={t('student.setSync.retry')} onPress={onComplete} style={{ minHeight: spacing.completionControlHeight }} />
  </View>;
  const syncing = state === 'syncing';
  return <FinishWorkoutButton disabled={disabled || state === 'reward'} progress={progress} finishing={finishing || (syncing && !keepProgress)}
    syncing={syncing} label={syncing ? t('student.setSync.syncing') : undefined} onComplete={onComplete} />;
}
