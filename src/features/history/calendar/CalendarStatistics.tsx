import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useStudentVideos } from '@/api/domains/videos';
import { Screen, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { LIFT_FAMILIES, LIFT_PRESENTATION } from '../model';
import type { GrowthLoaded } from '../types';
import type { CalendarModel } from './calendar-model';
import { calendarStatistics, combinedChange, estimateChange, type Scope } from './calendar-statistics';
import { dateName, Label, monthName, numberText, PageBar, PeriodPicker, ScopeSwitch, styles } from './CalendarControls';

type Props = {
  studentId: string; model: CalendarModel; data: GrowthLoaded; date: string; scope: Scope; today: string; onBack: () => void;
};
const signed = (value: number | null) => value == null ? '—' : (value > 0 ? '+' : '') + numberText(Math.round(value * 10) / 10);
const kg = (value: number | null) => value == null ? '—' : numberText(Math.round(value * 10) / 10);

function videoValue({ videoLimited, videoCount }: { videoLimited: boolean; videoCount: number | null }) {
  return videoCount == null ? '—' : (videoLimited ? '≥' : '') + numberText(videoCount);
}

export function CalendarStatistics({ studentId, model, data, date, scope, today, onBack }: Props) {
  const colors = useColors();
  const [period, setPeriod] = useState(date);
  const [range, setRange] = useState(scope);
  const yearly = range === 'year';
  const videos = useStudentVideos(studentId);
  const stats = useMemo(() => calendarStatistics(model.sessions, videos.isError ? null : videos.data?.videos ?? null, period, range, today),
    [model.sessions, videos.isError, videos.data?.videos, period, range, today]);
  const changes = LIFT_FAMILIES.map(family => {
    const samples = data.curves[family].series.rawEligible.filter(sample => {
      const point = data.sourcePoints?.get(sample.winnerPointId);
      return !point || !model.excludedEstimateLogs.has(point.setLogId);
    });
    return estimateChange(samples, stats.start, stats.end);
  });
  const total = combinedChange(changes);
  const gains = [...changes, total];
  const difference = (change: number | null) => change == null || change === 0 ? colors.textTertiary : change > 0 ? colors.trainingStatGain : colors.danger;
  const cards = [
    { icon: 'dumbbell', label: t('student.calendar.volume'), amount: numberText(stats.volume), unit: ' kg' },
    { icon: 'clock-outline', label: t('student.calendar.average'), amount: stats.average ?? '—', unit: stats.average ? t('student.calendar.units') : '' },
    { icon: 'video-outline', label: t('student.calendar.uploaded'), amount: videoValue(stats), unit: stats.videoCount == null ? '' : t('student.calendar.clips') },
  ] as const;
  const panel = { backgroundColor: colors.surfaceCard, borderRadius: 18, padding: 15 };
  return <Screen>
    <PageBar title={t('student.calendar.statsHeading')} onBack={onBack} />
    <View style={[styles.between, { paddingHorizontal: 18, paddingVertical: 10 }]}>
      <PeriodPicker stats date={period} scope={range} select={setPeriod} />
      <ScopeSwitch scope={range} change={setRange} />
    </View>
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 13, paddingBottom: 20, gap: 12 }}>
      {videos.isError && <Pressable onPress={() => void videos.refetch()} accessibilityRole="button">
        <Label muted size={13}>{t('student.calendar.statsError')}</Label>
      </Pressable>}
      {stats.empty && stats.videoCount === 0 && !gains.some(item => item.first != null) ? <View style={[styles.center, { gap: 12, minHeight: 300 }]}>
        <MaterialCommunityIcons color={colors.textMuted} size={32} name="calendar-blank-outline" />
        <Label muted>{t('student.calendar.empty')}</Label>
      </View> : <>
        <View style={[panel, styles.row, { paddingVertical: 19 }]}>
          {cards.map(({ label, amount, unit, icon }, index) =>
            <View key={label} style={{ flex: index ? 1 : 1.35, gap: 7, paddingLeft: index ? 11 : 0, paddingRight: index < 2 ? 8 : 0,
              borderLeftWidth: index ? 1 : 0, borderColor: colors.borderDefault }}>
              <View style={[styles.row, { gap: 5 }]}>
                <MaterialCommunityIcons name={icon} size={15} color={colors.textSecondary} />
                <Label size={12} muted style={styles.fill}>{label}</Label>
              </View>
              <Label strong size={22}>{amount}<Label size={12} muted>{unit}</Label></Label>
            </View>)}
        </View>
        {stats.videoLimited && <Label muted size={12} lines={0} style={{ marginHorizontal: 4 }}>{t('student.calendar.videoLimit')}</Label>}
        <View style={panel}>
          <View style={[styles.between, { marginBottom: 8 }]}>
            <Label strong size={16}>{t('student.calendar.change')}</Label>
            <Label strong size={total.delta == null ? 13 : 22} style={{ color: difference(total.delta) }}>
              {total.delta == null ? t('student.calendar.tooFew') : signed(total.delta) + ' kg'}
            </Label>
          </View>
          <TableRow header values={[t('student.calendar.main'), t('student.calendar.first'), t('student.calendar.last'), t('student.calendar.delta')]} />
          {gains.map((gain, i) => <TableRow key={i} strong={gain === total} accent={difference(gain.delta)}
            values={[gain === total ? t('student.calendar.total') : LIFT_PRESENTATION[LIFT_FAMILIES[i]].name,
              kg(gain.first), kg(gain.last), signed(gain.delta)]} />)}
          <Label size={12} muted lines={0} style={{ marginTop: 7 }}>{t('student.calendar.note')}</Label>
        </View>
        <View style={panel}>
          <Label strong size={16} style={{ marginBottom: 8 }}>{t(yearly ? 'student.calendar.monthTable' : 'student.calendar.weekTable')}</Label>
          <TableRow header values={[t(yearly ? 'student.calendar.months' : 'student.calendar.dates'),
            t('student.calendar.volumeKg'), t('student.calendar.average'), t('student.calendar.videos')]} />
          {stats.groups.map(group => {
            const from = Number(group.start.slice(8)), to = Number(group.end.slice(8));
            return <TableRow key={group.start} values={[
              yearly ? monthName(group.start) : t('student.calendar.daysLabel', [from === to ? from : from + '–' + to]),
              numberText(group.volume), group.average == null ? '—' : group.average + t('student.calendar.units'),
              group.videoCount == null ? '—' : videoValue(group) + t('student.calendar.clips'),
            ]} />;
          })}
        </View>
        <Label muted size={12} lines={0} style={{ marginHorizontal: 5, lineHeight: 19 }}>{t('student.calendar.statsNote', [dateName(stats.end)])}</Label>
      </>}
    </ScrollView>
  </Screen>;
}

function TableRow({ values, header, strong, accent }: { values: string[]; header?: boolean; strong?: boolean; accent?: string }) {
  const colors = useColors();
  return <View style={[styles.row, { minHeight: header ? 30 : 38, borderTopWidth: header ? 0 : 0.7, borderColor: colors.borderDefault }]}>
    {values.map((value, i) => <Label key={i} size={header ? 12 : 14} strong={strong || (i === 3 && Boolean(accent))} muted={header}
      style={[{ flex: i === 1 ? 1.25 : 1 }, i !== 0 && styles.end, i === 3 && accent ? { color: accent } : undefined]}>{value}</Label>)}
  </View>;
}
