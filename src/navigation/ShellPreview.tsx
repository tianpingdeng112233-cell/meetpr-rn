import { useRouter } from 'expo-router';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { buildDemoSeed } from '@/demo/seed';
import { AppButton, Card, font, radius, Screen, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { recommendedDate } from '@/domain/plan/sequence';
import { trainingWeekStrip } from '@/domain/plan/week-strip';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { StudentChatMessageRow, StudentCoachHeader, StudentFeedbackCardBody, StudentPlanChatCard } from '@/features/chat/StudentConversationScreen';
import { dashboardPlanSignature } from '@/features/chat/plan-seen';
import { buildGrowthCurves, buildGrowthStats, chartBuckets } from '@/features/history/model';
import { buildResolvedExerciseFamilies, formatKg } from '@/features/history/summary-model';
import { GrowthTotalCard } from '@/features/history/GrowthTotalCard';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { VolumeIntensityChart } from '@/features/history/VolumeIntensityChart';
import { PlanPreviewBody } from '@/features/training/PlanPreviewBody';
import { TrainingWeekStrip } from '@/features/training/TrainingWeekStrip';
import { getLocale, t, type TranslationKey } from '@/i18n';
import { elapsedLabel, shellCoachName, useUnboundShell, useWaitingTime } from './unbound-shell';

export type HistoryPreview = 'e1rm' | 'history' | 'intensity';
type Page = 'training' | 'chat' | HistoryPreview;
type Seed = ReturnType<typeof buildDemoSeed>;
const titles = {
  training: 'student.studentRootView.copy002', chat: 'shell.demoCoach', e1rm: 'student.progressMenu.e1rm',
  history: 'student.e1rmSourceHistory', intensity: 'student.progressMenu.intensity',
} as const;
export const previewTitle = (page: Page) => t(titles[page]);
const ignorePress = () => {};

function ExampleBadge() {
  const colors = useColors();
  return <Text style={{ ...font.body(12, 'semibold'), alignSelf: 'center', color: colors.textSecondary, borderColor: colors.borderDefault,
    borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: spacing.point2 }}>{t('shell.example')}</Text>;
}

function InvitationCard({ page }: { page: Page }) {
  const colors = useColors();
  const shell = useUnboundShell();
  const now = useWaitingTime(Boolean(shell?.pending));
  if (!shell) return null;
  const pending = shell.pending;
  return <Card style={{ margin: spacing.base, padding: spacing.base, gap: spacing.sm }}>
    {pending ? <Pressable accessibilityRole="button" onPress={shell.openDetails} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <MaterialCommunityIcons name="clock-outline" size={28} color={colors.goldText} />
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Text style={{ ...font.body(16, 'bold'), color: colors.textPrimary }}>{t('shell.waiting', [shellCoachName(pending)])}</Text>
        <Text style={{ ...font.body(13), color: colors.textMuted }}>{now - Date.parse(pending.submitted_at) < 60000
          ? t('shell.justSent') : t('shell.elapsed', [elapsedLabel(pending.submitted_at, now)])}</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
    </Pressable> : <>
      <Text style={{ ...font.body(15, 'semibold'), color: colors.textPrimary, textAlign: 'center' }}>{t(`shell.${page}`)}</Text>
      <AppButton label={t('shell.code')} onPress={shell.openDetails} />
    </>}
  </Card>;
}

const exerciseLabels: Record<string, TranslationKey> = {
  Squat: 'rpeTable.squat', 'Bench Press': 'rpeTable.bench', Deadlift: 'rpeTable.deadlift',
  'Leg Press': 'shell.legPress', 'Cable Row': 'shell.cableRow', 'Pull-up': 'shell.pullUp',
};

function SampleContent({ page, seed, day, today }: { page: Page; seed: Seed; day: Seed['plan']['days'][number]; today: string }) {
  const colors = useColors();
  const exercises = new Map(seed.exercises.map(item => [item.id, item]));
  const exerciseName = (id: string) => {
    const name = exercises.get(id)?.name ?? '';
    return exerciseLabels[name] ? t(exerciseLabels[name]) : name;
  };
  const dateLabel = (date: string) => new Intl.DateTimeFormat(getLocale(), { month: 'short', day: 'numeric', weekday: 'short', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
  if (page === 'training') return <>
    <TrainingWeekStrip plan={seed.plan} strip={trainingWeekStrip(seed.plan, day.id, today)} readOnly onSelect={ignorePress} />
    <PlanPreviewBody day={day} title={dateLabel(today)} unit="kg" showPreviewLabel={false}
      exerciseName={exerciseName} />
  </>;
  if (page === 'chat') {
    return <>
      <StudentPlanChatCard notice={{ signature: dashboardPlanSignature(seed.plan), weekIndex: day.week_number }} onPress={ignorePress} />
      {seed.messages.slice(0, 2).map((message, i) => <StudentChatMessageRow key={message.id} message={{ ...message, set_ref: undefined,
        body: getLocale() === 'en' ? message.body : t(i ? 'shell.lastSession' : 'shell.newWeek') }}
        outgoing={message.sender_id === seed.user.id} read openImage={ignorePress} />)}
      {seed.feedback.slice(0, 2).map((feedback, i) => <StudentFeedbackCardBody key={feedback.id}
        feedback={{ ...feedback, text: getLocale() === 'en' ? feedback.text : t(i ? 'shell.benchFeedback' : 'shell.feedback') }}
        date={dateLabel(feedback.day_date!)} />)}
    </>;
  }
  if (page === 'intensity') return <Card style={{ padding: spacing.base }}>
    <Text style={{ ...font.body(14), color: colors.textSecondary }}>{t('student.trainingHistoryView.copy008')}</Text>
    <VolumeIntensityChart series={chartBuckets(seed.logs)} isUnlocked />
  </Card>;
  if (page === 'history') {
    const dates = [...new Set(seed.logs.map(log => log.logged_date))].reverse();
    return dates.map(date => {
      const recordedDay = seed.plan.days.find(item => recommendedDate(seed.plan, item) === date)!;
      const volume = seed.logs.filter(log => log.logged_date === date)
        .reduce((sum, log) => sum + Number(log.weight_kg) * (log.reps ?? 0), 0);
      return <Card key={date} style={{ padding: spacing.base, gap: spacing.xs }}>
        <Text style={{ ...font.body(15, 'bold'), color: colors.textPrimary }}>{dateLabel(date)}</Text>
        <Text style={{ ...font.body(14), color: colors.textSecondary }}>{recordedDay.exercises.filter(ex => ex.is_main_lift).map(ex => exerciseName(ex.exercise_id)).join(' · ')}</Text>
        <Text style={{ ...font.mono(13), color: colors.textPrimary }}>{formatKg(volume)} kg</Text>
      </Card>;
    });
  }
  const curves = buildGrowthCurves(seed.logs, buildResolvedExerciseFamilies(exercises, seed.profile), new Date());
  return <>
    <View style={{ flexDirection: 'row', gap: spacing.xs }}>
      {(['total', 'squat', 'bench', 'deadlift'] as const).map(lift => <Text key={lift}
        style={{ flex: 1, paddingVertical: spacing.sm, borderRadius: radius.control, textAlign: 'center',
          ...font.body(13, 'semibold'), backgroundColor: lift === 'total' ? colors.ctaBackground : colors.surfaceCard,
          color: lift === 'total' ? colors.ctaText : colors.textPrimary }}>
        {lift === 'total' ? t('student.progressMenu.total') : t(`rpeTable.${lift}`)}
      </Text>)}
    </View>
    <GrowthTotalCard curves={curves} headlineKg={buildGrowthStats(seed.logs, curves).sbdTotalKg} range="30" />
  </>;
}

export function ShellPreview({ page }: { page: Page }) {
  const colors = useColors();
  const router = useRouter();
  const today = localDateText(new Date());
  const seed = useMemo(() => buildDemoSeed(today), [today]);
  const day = seed.plan.days.find(item => recommendedDate(seed.plan, item) === today)!;
  const badge = <ExampleBadge />;
  return <Screen edges={['top', 'left', 'right']}>
    {page === 'chat' ? <StudentCoachHeader name={previewTitle(page)} badge={badge} /> :
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: spacing.base, gap: spacing.sm }}>
        {page === 'training' ? <Text style={{ ...font.display(26), color: colors.textPrimary, margin: spacing.base }}>W{day.week_number}</Text>
          : <View style={{ flex: 1 }}><ProgressPageHeader title={previewTitle(page)} onBack={() => router.back()} /></View>}
        {badge}
      </View>}
    <ScrollView contentContainerStyle={{ padding: spacing.base }}>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ opacity: 0.5, gap: spacing.base }}>
        <SampleContent page={page} seed={seed} day={day} today={today} />
      </View>
    </ScrollView>
    <InvitationCard page={page} />
  </Screen>;
}
