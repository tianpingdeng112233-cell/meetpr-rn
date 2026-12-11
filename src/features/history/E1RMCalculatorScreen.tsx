import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { onboardingKeys, onboardingRepository } from '@/api/domains/onboarding';
import { useSessionStore } from '@/api/session';
import { Card, font, radius, Screen, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { E1RM_MATH } from '@/domain/e1rm/constants';
import { RPE_TABLE_COLUMNS, rpeTable } from '@/domain/e1rm/rpe-table';
import { t } from '@/i18n';
import { convertSet } from './e1rm-conversion';
import { ProgressPageHeader } from './ProgressPageHeader';
import { RPEGrid } from './RPEGrid';

const percentages = rpeTable(null, 'kg');

function Stepper({ label, children, onStep }: { label: string; children: ReactNode; onStep: (direction: number) => void }) {
  const colors = useColors();
  const step = (direction: number, sign: string) => <Pressable accessibilityRole="button" accessibilityLabel={label + ' ' + sign}
    onPress={() => onStep(direction)} style={{ minWidth: 36, minHeight: spacing.minimumHitTarget, justifyContent: 'center', alignItems: 'center' }}>
    <Text style={{ ...font.body(20), color: colors.textPrimary }}>{sign}</Text>
  </Pressable>;
  return <View style={{ flex: 1, gap: spacing.xs }}>
    <Text style={{ ...font.body(13), color: colors.textSecondary }}>{label}</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.surfaceCard, borderRadius: radius.control }}>
      {step(-1, '−')}{children}{step(1, '+')}
    </View>
  </View>;
}

export function E1RMCalculatorScreen() {
  const colors = useColors();
  const router = useRouter();
  const id = useSessionStore(state => state.user?.id ?? '');
  // Observe the account's cached unit without triggering a profile request.
  const { data: profile } = useQuery({
    queryKey: onboardingKeys.profile(id), queryFn: () => onboardingRepository.get(id), enabled: false,
  });
  const unit = profile?.unit_preference === 'lb' ? 'lb' : 'kg';
  const [weight, setWeight] = useState('100');
  const [reps, setReps] = useState(5);
  const [rpe, setRpe] = useState(8);
  const kg = Number(weight.replace(',', '.'));
  const result = convertSet(kg, reps, rpe, unit);
  const numberStyle = { ...font.mono(17, 'bold'), color: colors.textPrimary };
  return <Screen edges={['top', 'left', 'right']}>
    <ProgressPageHeader title={t('shell.calculator')} onBack={() => router.back()} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.base, gap: spacing.base, paddingBottom: spacing.xxl }}>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Stepper label={t('student.accessory.pad.weight') + ' (kg)'} onStep={d => setWeight(String(Math.max(0, (Number.isFinite(kg) ? kg : 0) + d * E1RM_MATH.suggestionIncrementKg)))}>
          <TextInput accessibilityLabel={t('student.accessory.pad.weight')} keyboardType="decimal-pad" value={weight} onChangeText={setWeight}
            style={[numberStyle, { flex: 1, textAlign: 'center', paddingHorizontal: 0 }]} />
        </Stepper>
        <Stepper label={t('rpeTable.reps')} onStep={d => setReps(r => Math.max(1, Math.min(E1RM_MATH.rtsMaximumReps, r + d)))}>
          <Text style={numberStyle}>{reps}</Text>
        </Stepper>
      </View>
      <View style={{ gap: spacing.xs }}>
        <Text style={{ ...font.body(13), color: colors.textSecondary }}>RPE</Text>
        <View style={{ flexDirection: 'row', gap: 2 }}>{[...RPE_TABLE_COLUMNS].reverse().map(value =>
          <Pressable key={value} accessibilityRole="button" accessibilityLabel={'RPE ' + value} accessibilityState={{ selected: value === rpe }}
            onPress={() => setRpe(value)} style={{ flex: 1, minHeight: spacing.minimumHitTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: value === rpe ? colors.ctaBackground : colors.surfaceCard }}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.mono(13), color: value === rpe ? colors.ctaText : colors.textPrimary }}>{value}</Text>
          </Pressable>)}</View>
      </View>
      <Card style={{ padding: spacing.base, gap: spacing.sm }}>
        <Text style={{ ...font.mono(13), color: colors.textSecondary }}>e1RM</Text>
        <Text style={{ ...font.mono(32, 'bold'), color: colors.textPrimary }}>{result.estimate?.toFixed(1) ?? '—'} <Text style={{ ...font.mono(15) }}>{unit}</Text></Text>
        <Text style={{ ...font.mono(14), color: colors.textSecondary }}>{weight || '—'} kg ÷ <Text style={{ backgroundColor: colors.goldSoft, color: colors.goldText }}>{result.percent}</Text></Text>
      </Card>
      <RPEGrid table={percentages} reps={result.reps} column={result.column} />
    </ScrollView>
  </Screen>;
}
