import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { Screen, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { gymDayToday, localDateText } from '@/domain/plan/workout-date-policy';
import { t } from '@/i18n';
import { addUtcDays, utcDayDistance } from '../summary-model';
import { isoWeekStart } from '../model';
import type { GrowthLoaded } from '../types';
import { Label, PeriodPicker, ScopeSwitch, StatusLabel, monthName, styles, weekdayName } from './CalendarControls';
import { MonthGrid } from './MonthGrid';
import { CalendarDetails } from './CalendarDetails';
import { CalendarStatistics } from './CalendarStatistics';
import { buildCalendar, type CalendarModel } from './calendar-model';
import { endOfMonth, type Scope } from './calendar-statistics';
import { calendarCamera, centerDate } from './viewport';

type Page = { type: 'detail'; date: string; exercise?: string; sessionId?: string } | { type: 'stats' };
type Props = { data: GrowthLoaded; studentId: string; onBack: () => void };

export function TrainingCalendar({ data, studentId, onBack }: Props) {
  const colors = useColors();
  const today = gymDayToday();
  const model = useMemo(() => buildCalendar(data, today), [data, today]);
  const [camera, setCamera] = useState(() => calendarCamera(model.focus, true));
  const [scope, setScope] = useState<Scope>('month');
  const [page, setPage] = useState<Page | null>(null);
  const visible = centerDate(camera);
  const goBack = useCallback(() => setPage(null), []);
  const open = useCallback((date: string, exercise?: string, sessionId?: string) => {
    setPage({ type: 'detail', date, exercise, sessionId });
  }, []);
  useFocusEffect(useCallback(() => {
    if (!page) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => subscription.remove();
  }, [page, goBack]));

  const jump = (date: string) => setCamera(calendarCamera(date, false));
  const detail = page?.type === 'detail' ? model.days.get(page.date) : undefined;
  if (page?.type === 'detail' && detail) return <CalendarDetails studentId={studentId} sessions={[...detail.sessions, ...detail.moved]} initial={page}
    onBack={goBack} locate={date => { setCamera(calendarCamera(date, true)); goBack(); }} />;
  if (page?.type === 'stats') return <CalendarStatistics studentId={studentId} model={model} data={data}
    date={visible} scope={scope} today={localDateText(new Date())} onBack={goBack} />;
  return <Screen style={{ backgroundColor: colors.surfaceCard }}>
    <View style={{ borderBottomWidth: 1, borderColor: colors.borderDefault }}>
      <View style={[styles.between, { paddingLeft: 4, paddingRight: 16, height: 56 }]}>
        <View style={[styles.row, { flex: 1 }]}>
          <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('student.feedbackInboxView.copy005')}
            hitSlop={{ left: 10, right: 4 }} style={[styles.center, { height: 44, width: 26 }]}>
            <MaterialCommunityIcons name="chevron-left" color={colors.textSecondary} size={23} />
          </Pressable>
          <PeriodPicker date={visible} scope={scope} select={jump} />
        </View>
        <ScopeSwitch scope={scope} focused={camera.scale > 1} change={next => {
          if (next === 'month' && scope === 'month') {
            if (camera.scale > 1) jump(visible);
            else {
              const anchor = model.sessions.find(item => item.date.slice(0, 7) === visible.slice(0, 7));
              setCamera(calendarCamera(anchor?.date ?? visible, true));
            }
          }
          setScope(next);
        }} />
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Pressable testID="calendar-stats" accessibilityRole="button" accessibilityLabel={t('student.calendar.stats')}
            onPress={() => setPage({ type: 'stats' })} hitSlop={5}
            style={[styles.row, { gap: 5, paddingHorizontal: 15, height: 37, backgroundColor: colors.surfaceRaised, borderRadius: 24 }]}>
            <MaterialCommunityIcons name="chart-bar" size={17} color={colors.textPrimary} />
            <Label strong>{t('student.calendar.stats')}</Label>
          </Pressable>
        </View>
      </View>
      <View style={[styles.row, { paddingHorizontal: 17, paddingBottom: 12, paddingTop: 3, gap: 17 }]}>
        <StatusLabel status="complete" /><StatusLabel status="active" /><StatusLabel status="pending" />
      </View>
      {!model.sessions.length && <Label style={[styles.middle, { marginBottom: 9 }]} muted>{t('student.calendar.noTraining')}</Label>}
    </View>
    {scope === 'month'
      ? <MonthGrid camera={camera} setCamera={setCamera} model={model} today={today} open={open} />
      : <YearGrid year={visible.slice(0, 4)} today={today} model={model} jump={date => { jump(date); setScope('month'); }} />}
  </Screen>;
}

function YearGrid({ year, today, model, jump }: {
  year: string; today: string; model: CalendarModel; jump: (date: string) => void;
}) {
  const colors = useColors();
  const weekdays = Array.from({ length: 7 }, (_, i) => weekdayName(i));
  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 3, paddingVertical: 6 }}>
    {Array.from({ length: 12 }, (_, index) => {
      const month = year + '-' + String(index + 1).padStart(2, '0');
      const first = month + '-01';
      const start = isoWeekStart(first);
      const total = utcDayDistance(start, endOfMonth(first)) + 1;
      return <Pressable key={month} testID={'annual-' + month} accessibilityRole="button" accessibilityLabel={monthName(first)}
        style={{ width: '33.333%', paddingHorizontal: 5, paddingVertical: 6 }} onPress={() => jump(first)}>
        <Label size={16} strong style={{ marginBottom: 5, paddingLeft: 2 }}>{monthName(first)}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', minHeight: 132 }}>
          {weekdays.map((weekday, i) => <Label key={i} muted size={10} style={[styles.middle, { width: '14.285%', lineHeight: 19 }]}>
            {weekday.slice(-1).match(/[a-z]/i) ? weekday[0] : weekday.slice(-1)}
          </Label>)}
          {Array.from({ length: total }, (_, offset) => {
            const date = addUtcDays(start, offset);
            const day = model.days.get(date);
            const status = day?.sessions[0]?.status;
            const color = status === 'complete' ? colors.success : status === 'active' ? colors.gold400 : colors.chartLine;
            return <View key={date} testID={'annual-' + date} style={[styles.center, { width: '14.285%', height: 19 }]}>
              {date >= first && <>
                <Label strong={Boolean(status)} size={11} style={date === today ? { textDecorationLine: 'underline' } : undefined}>
                  {Number(date.slice(8))}
                </Label>
                {status && <View style={{ borderWidth: 1, borderColor: color, width: 4, height: 4, borderRadius: 2,
                  backgroundColor: status === 'pending' ? undefined : color }} />}
                {!status && Boolean(day?.moved.length) && <View style={{ width: 7, height: 2, backgroundColor: colors.chartLine }} />}
              </>}
            </View>;
          })}
        </View>
      </Pressable>;
    })}
  </ScrollView>;
}
