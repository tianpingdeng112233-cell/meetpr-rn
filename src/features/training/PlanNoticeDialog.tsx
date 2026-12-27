import { Modal } from '@/navigation/student-visibility';
import { ScrollView, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import { useTheme } from '@/design/theme';
import type { NoticeDay, PlanNotice } from '@/domain/plan/plan-notice';
import { getLocale, t } from '@/i18n';
import { weekDateLabel } from './week-date-label';

function weekNames(weeks: number[]) {
  if (weeks.length > 1 && weeks.at(-1) === weeks[0] + weeks.length - 1) return 'W' + weeks[0] + '–W' + weeks.at(-1);
  return weeks.map(w => 'W' + w).join(getLocale() === 'en' ? ', ' : '、');
}

function TrainingWeek({ week, days }: { week: number; days: NoticeDay[] }) {
  const colors = useColors();
  const dark = useTheme().scheme === 'dark';
  const columns = Math.min(7, Math.max(4, days.length));
  const size = [33, 30, 28, 26][columns - 4];
  return <View style={{ flexDirection: 'row' }}>
    <Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.display(17), width: 40, color: colors.textPrimary, marginTop: 20, lineHeight: size }}>W{week}</Text>
    <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 }}>
      {days.map(({ date }, i) => <View key={i} accessible accessibilityLabel={weekDateLabel(date)}
        style={{ width: `${100 / columns}%`, alignItems: 'center', gap: 6 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.body(11), color: colors.textMuted }}>{weekDateLabel(date, true)}</Text>
        <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
          backgroundColor: dark ? colors.textPrimary : colors.gold200 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.mono(size < 30 ? 13 : 14, 'semibold'),
            color: dark ? colors.bgBase : colors.gold900 }}>{Number(date.slice(-2))}</Text>
        </View>
      </View>)}
    </View>
  </View>;
}

type Props = { notice: PlanNotice; coach: string; dismiss(): void; accept(receipt: string): void };

export function PlanNoticeDialog({ notice, coach, dismiss, accept }: Props) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const weeks = [...new Set(notice.days.map(day => day.position[0]))];
  const names = weekNames(weeks);
  const isNew = notice.kind === 'new';
  const summary = t(isNew ? 'planNotice.total' : notice.partial ? 'planNotice.partial' : 'planNotice.added', [names, notice.days.length]);
  const receipt = isNew ? t('planNotice.accepted') :
    t(notice.partial ? 'planNotice.acceptedPartial' : 'planNotice.acceptedWeeks', [names, notice.days.length]);
  const body = { ...font.body(14), color: colors.textSecondary };
  return <Modal visible transparent statusBarTranslucent animationType={reduced ? 'none' : 'fade'} onRequestClose={dismiss}>
    <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: 28, backgroundColor: 'rgba(17,24,39,0.42)' }}>
      <View accessibilityViewIsModal style={{ width: '100%', alignSelf: 'center', maxWidth: 340, maxHeight: '90%',
        backgroundColor: colors.surfaceCard, borderRadius: 24 }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 24, gap: 18 }}>
          <View>
            <Text accessibilityRole="header" style={{ ...font.body(19, 'semibold'), paddingRight: 34, color: colors.textPrimary }}>
              {t(isNew ? 'planNotice.new' : 'planNotice.extension', [coach])}
            </Text>
            <Text style={{ ...body, marginTop: 5 }}>{notice.name} · {summary}</Text>
          </View>
          <View style={{ backgroundColor: colors.bgBase, borderRadius: 16, paddingLeft: 16, paddingRight: 10, paddingVertical: 14, gap: 16 }}>
            {weeks.slice(0, isNew ? 1 : 2).map(week =>
              <TrainingWeek key={week} week={week} days={notice.days.filter(day => day.position[0] === week)} />)}
            {!isNew && weeks.length > 2 && <Text style={body}>{t('planNotice.plus', [weekNames(weeks.slice(2))])}</Text>}
          </View>
          {isNew && notice.status === 'upcoming' && <Text style={{ ...body, lineHeight: 21 }}>{t('planNotice.keep')}</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel={t('planNotice.accept')} onPress={() => accept(receipt)}
            style={{ minHeight: 50, borderRadius: radius.pill, backgroundColor: colors.ctaBackground, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ ...font.body(16, 'semibold'), color: colors.ctaText }}>{t('planNotice.accept')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('training.explainer.close')} onPress={dismiss}
            style={{ position: 'absolute', right: 4, top: 4, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Path d="M6 6l12 12M18 6 6 18" stroke={colors.textMuted} strokeWidth={2} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}
