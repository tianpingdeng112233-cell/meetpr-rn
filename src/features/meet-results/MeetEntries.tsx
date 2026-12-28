import { useStudentFeedback } from '@/navigation/student-feedback';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useMeetList, type MeetList } from '@/api/domains/meet-results';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { singleLift } from '@/domain/meet/event';
import { t } from '@/i18n';
import { meetBests, resultKg } from './meet-trend';
import { dismissalKey, firstMeetRun } from './reminder-storage';
import { Copy, kg, MeetButton, row } from './ui';

type Target = NonNullable<MeetList['target']>;
type Props = { studentId: string; today?: string };
function pendingTarget(data: MeetList | null | undefined, today: string) {
  const target = data?.target;
  return target && !target.recorded && target.competition_date < today ? target : null;
}
const targetRoute = (target: Target) => ({ pathname: '/progress/meet-entry' as const,
  params: { targetDate: target.competition_date, targetClass: target.target_weight_class ?? '' } });
function targetLine(date: string, target: Target) {
  const lift = singleLift(target.event);
  return [date, target.target_weight_class?.replace(' · ', ' '), lift && t(`meet.${lift}`)].filter(Boolean).join(' · ');
}

export function MeetGrowthRow({ studentId, today = localDateText(new Date()) }: Props) {
  const { data } = useMeetList(studentId);
  const router = useRouter();
  const c = useColors();
  if (!data) return null;
  const target = pendingTarget(data, today);
  const { total: best, featuredSingles } = meetBests(data.items);
  const kind = target ? 'pending' : data.items.length ? 'recorded' : 'empty';
  const meta = [t('meet.count', [data.items.length]), best?.gl_points && 'GL ' + best.gl_points].filter(Boolean).join(' · ');
  return <Pressable accessibilityRole="button" testID={'meet-growth-' + kind}
    onPress={() => router.push(target ? targetRoute(target) : '/progress/meets')}
    style={[row, { padding: 16, minHeight: 80, borderRadius: 20, backgroundColor: c.reviewHeroTop }]}>
    <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: c.surfaceCard }}><MaterialCommunityIcons name="trophy-outline" size={22} color={c.goldText} /></View>
    <View style={{ flex: 1, gap: 3 }}><Copy bold size={17}>{t('meet.mine')}</Copy>
      <Copy muted size={12}>{target ? targetLine(target.competition_date.slice(5), target) : kind === 'empty' ? t('meet.empty') : meta}</Copy></View>
    {target ? <Copy gold bold size={12} style={{ maxWidth: '40%' }}>● {t('meet.pending')}</Copy> :
      featuredSingles.length ? <View style={[row, { gap: 16, maxWidth: '50%' }]}>
        {featuredSingles.map(({ lift, meet }) => <View key={lift} style={{ alignItems: 'flex-end', flexShrink: 1 }}>
          <Copy gold size={12} numberOfLines={1} adjustsFontSizeToFit>{t(`meet.${lift}`)}</Copy>
          <Copy numberOfLines={1} adjustsFontSizeToFit style={font.display(21, 'black')}>{kg(resultKg(meet))}</Copy>
        </View>)}
      </View> : kind === 'recorded' ? <Copy style={font.display(26, 'black')}>{kg(best?.total_kg ?? null)}</Copy> : null}
    <MaterialCommunityIcons name="chevron-right" size={20} color={c.textMuted} />
  </Pressable>;
}

export function MeetReminder({ studentId, today = localDateText(new Date()) }: Props) {
  const feedback = useStudentFeedback();
  const router = useRouter();
  const client = useQueryClient();
  const c = useColors();
  const { data } = useMeetList(studentId);
  const target = pendingTarget(data, today);
  const key = dismissalKey(studentId, target?.competition_date ?? '');
  const preference = useQuery({ queryKey: ['meet-reminder', key], enabled: !!target,
    queryFn: async () => ({ first: await firstMeetRun(today), dismissed: !!await AsyncStorage.getItem(key) }) });
  if (!target || !preference.data || preference.data.dismissed || target.competition_date < preference.data.first) return null;
  const close = async () => {
    try {
      await AsyncStorage.setItem(key, '1');
      client.setQueryData(['meet-reminder', key], { ...preference.data, dismissed: true });
    } catch { feedback.alert(t('meet.dismissError')); }
  };
  return <View style={{ padding: 16, gap: 12, borderRadius: 20, borderWidth: 1, borderColor: c.goldSoft, backgroundColor: c.reviewHeroTop }}>
    <View style={row}><MaterialCommunityIcons name="trophy-outline" size={26} color={c.goldText} />
      <View style={{ flex: 1 }}><Copy bold size={18}>{t('meet.reminder')}</Copy><Copy muted mono size={12}>{targetLine(target.competition_date, target)}</Copy></View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('meet.close')} hitSlop={10} onPress={close}><MaterialCommunityIcons name="close" size={22} color={c.textSecondary} /></Pressable></View>
    <MeetButton label={t('meet.entry')} onPress={() => router.push(targetRoute(target))} />
  </View>;
}
