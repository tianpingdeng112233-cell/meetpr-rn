import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { ProfileEditor } from '@/features/profile/ProfileEditor';
import { useBodyWeights } from '@/api/domains/body-weights';
import type { OnboardingProfile } from '@/api/domains/onboarding';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { BodyWeightSheet } from '@/features/history/BodyWeightSheet';
import { useDailyWeight } from '@/features/settings/daily-weight';
import { t } from '@/i18n';
import { weightStripModel } from './weight-strip-model';

export function MeetWeightStrip({ studentId, profile, today, readOnly = false, onEditingChange }: { studentId: string; profile?: OnboardingProfile | null; today: string; readOnly?: boolean; onEditingChange?: (editing: boolean) => void }) {
  const colors = useColors();
  const setting = useDailyWeight(studentId);
  const weights = useBodyWeights(studentId);
  const [editing, setEditing] = useState<'weight' | 'competition' | null>(null);
  useEffect(() => () => onEditingChange?.(false), [onEditingChange]);
  const [preview, setPreview] = useState<string | null>(null);
  const model = weightStripModel({ today, settingOn: setting.data === true,
    meet: profile?.is_competing && profile.competition_date ? { date: profile.competition_date } : null,
    todayRecord: weights.data?.records.find(record => record.recorded_on === today) ?? null });
  const startEditing = (section: 'weight' | 'competition') => {
    if (readOnly) return;
    onEditingChange?.(true);
    setPreview(null);
    setEditing(section);
  };
  const closeEditor = () => {
    onEditingChange?.(false);
    setEditing(null);
    setPreview(null);
  };
  const value = editing === 'weight' && preview !== null ? preview : model.weight;
  const countdownKey = profile?.competition_event === 'bench' ? 'student.weightStrip.untilBench'
    : profile?.competition_event === 'deadlift' ? 'student.weightStrip.untilDeadlift' : 'student.weightStrip.untilMeet';
  const countdown = model.kind !== 'meet-weight' ? undefined : model.days === 0
    ? t('student.weightStrip.meetToday') : t(countdownKey, [model.days]);
  return <>
    {model.kind !== 'hidden' && <View testID="training.meetWeightStrip" style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.borderHairline, backgroundColor: colors.surfaceCard, flexDirection: 'row', overflow: 'hidden' }}>
      {model.kind === 'meet-weight' ? <Pressable disabled={readOnly} accessibilityState={{ disabled: readOnly }} accessibilityRole="button" accessibilityLabel={countdown} onPress={() => startEditing('competition')} style={{ flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRightWidth: 1, borderRightColor: colors.borderHairline }}>
        <MaterialCommunityIcons name="flag-outline" size={16} color={colors.textSecondary} />
        <Text style={{ flex: 1, ...font.body(15, 'bold'), fontVariant: ['tabular-nums'], color: colors.textPrimary }}>{countdown}</Text>
      </Pressable> : null}
      <Pressable disabled={readOnly} accessibilityState={{ disabled: readOnly }} accessibilityRole="button" accessibilityLabel={model.weight ? `${t('student.weightStrip.today')} ${model.weight} kg` : t('student.weightStrip.log')} onPress={() => startEditing('weight')} style={{ flex: 1, minHeight: 48, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <Text style={{ ...font.body(12), color: colors.textSecondary, flexShrink: 1 }}>{t('student.weightStrip.today')}</Text>
        {value != null ? <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}><Text style={{ ...font.mono(15, 'bold'), color: editing === 'weight' ? colors.goldText : colors.textPrimary }}>{value}</Text><Text style={{ ...font.body(12), color: colors.textSecondary }}>kg</Text></View>
          : <View style={{ minHeight: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: colors.goldSoft, justifyContent: 'center' }}><Text style={{ ...font.body(13, 'semibold'), color: colors.goldText }}>{t('student.weightStrip.log')}</Text></View>}
      </Pressable>
    </View>}
    {editing === 'competition' && !readOnly && <ProfileEditor key={studentId} section="competition" profile={profile ?? null} onClose={closeEditor} />}
    {editing === 'weight' && !readOnly ? <BodyWeightSheet studentId={studentId} onPreview={setPreview} onClose={closeEditor} /> : null}
  </>;
}
