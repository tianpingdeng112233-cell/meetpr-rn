import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useColors } from '@/design/theme';
import { font } from '@/design/tokens';
import { t } from '@/i18n';
import { Controls } from './Controls';
import { MonthStream } from './MonthStream';
import { Weekdays, WeekRow } from './WeekRow';
import { defaultDay, modes, monthsBetween, monthWeeks, type CalendarDays, type CalendarMode } from './viewport';

export type WorkoutCalendarProps = {
  /** Local YYYY-MM-DD dates, with inclusive YYYY-MM bounds. */
  today: string;
  location?: { date: string };
  startMonth: string;
  endMonth: string;
  days: CalendarDays;
  /** Include both account and feature in this key. */
  storageKey: string;
  mode?: CalendarMode;
  onModeChange?: (mode: CalendarMode) => void;
  onMonthChange?: (month: string) => void;
  onBack?: () => void;
  renderRight?: (month: string) => ReactNode;
  renderList: (date: string, selectDate: (date: string) => void) => ReactNode;
  /** Supply only while empty. */
  emptyState?: ReactNode;
};

export function WorkoutCalendar(props: WorkoutCalendarProps) {
  return <Calendar key={props.storageKey} {...props} />;
}

function Calendar({ today, location, startMonth, endMonth, days, storageKey, mode: controlled, onModeChange,
  onMonthChange, onBack, renderRight, renderList, emptyState }: WorkoutCalendarProps) {
  const c = useColors();
  const { width, fontScale } = useWindowDimensions();
  const scale = Math.min(1.3, Math.max(1, fontScale));
  const months = useMemo(() => monthsBetween(startMonth, endMonth), [startMonth, endMonth]);
  const current = today.slice(0, 7);
  const clamp = (month: string) => month < startMonth ? startMonth : month > endMonth ? endMonth : month;
  const [visible, setVisible] = useState(clamp(current));
  const month = clamp(visible);
  const [destination, jump] = useState<{ month: string; date?: string }>({ month });
  const [inView, setInView] = useState(true);
  const [selected, select] = useState<string>();
  const [saved, save] = useState<CalendarMode>();
  const mode = controlled ?? saved;
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(storageKey).catch(() => null).then(value => {
      const restored = modes.find(key => key === value);
      if (active) save(previous => previous ?? restored ?? 'names');
    });
    return () => { active = false; };
  }, [storageKey]);

  useEffect(() => { onMonthChange?.(month); }, [month, onMonthChange]);
  const report = useCallback((key: string, visible: boolean) => {
    setVisible(key);
    setInView(visible);
  }, []);
  const switchMode = useCallback((next: CalendarMode) => {
    if (next === mode) return;
    if (mode === 'list') jump({ month });
    if (next === 'list') select(undefined);
    save(next);
    onModeChange?.(next);
    void AsyncStorage.setItem(storageKey, next).catch(() => undefined);
  }, [mode, month, onModeChange, storageKey]);

  function choose(key: string) {
    if (!months.includes(key)) return;
    setVisible(key);
    jump({ month: key });
    select(undefined);
  }
  function selectDate(date: string) {
    const target = date.slice(0, 7);
    if (!months.includes(target)) return;
    if (target !== month) choose(target);
    select(date);
  }
  const [lastLocation, setLastLocation] = useState(location);
  if (location && lastLocation !== location) {
    setLastLocation(location);
    const month = location.date.slice(0, 7);
    setVisible(month);
    jump({ month, date: location.date });
    select(location.date);
  }
  const swipe = Gesture.Pan().withTestId('calendar-swipe').runOnJS(true).activeOffsetX([-16, 16]).failOffsetY([-18, 18]).onEnd(e => {
    if (Math.abs(e.translationX) < 36) return;
    const next = months[months.indexOf(month) + (e.translationX < 0 ? 1 : -1)];
    if (next) choose(next);
  });
  if (!months.length || !mode) return null;
  const list = mode === 'list';
  const date = list ? selected?.startsWith(month) ? selected : defaultDay(month, today, days) : '';
  return <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bgBase }}>
      <Controls month={month} months={months} mode={mode} onBack={onBack} choose={choose} switchMode={switchMode} right={renderRight?.(month)} />
      <Weekdays />
      <View style={{ flex: 1 }}>
        {list ? <>
          <GestureDetector gesture={swipe}>
            <View collapsable={false} style={{ backgroundColor: c.surfaceCard, borderBottomWidth: 1, borderColor: c.calendarLine }}>
              {monthWeeks(month).map((week, index) => <WeekRow key={index} week={week} today={today} mode="list" width={width}
                days={days} scale={scale} selected={date} select={selectDate} />)}
            </View>
          </GestureDetector>
          <View style={{ flex: 1 }}>{emptyState ?? renderList(date, selectDate)}</View>
        </> : <>
          <MonthStream months={months} days={days} mode={mode} today={today} scale={scale}
            destination={destination} report={report} switchMode={switchMode} />
          {emptyState && <View style={{ position: 'absolute', left: 18, right: 18, bottom: 18 }}>{emptyState}</View>}
        </>}
        {months.includes(current) && (list ? month !== current : !inView) &&
          <Pressable testID="calendar-today" accessibilityRole="button" onPress={() => { choose(current); select(today); }}
            style={{ position: 'absolute', bottom: emptyState ? 102 : 14, left: 16, minHeight: 44, borderRadius: 22, elevation: 4,
              paddingHorizontal: 20, justifyContent: 'center', backgroundColor: c.softGoldButton, borderColor: c.gold500, borderWidth: 1.3 }}>
            <Text style={{ ...font.body(16, 'semibold'), color: c.finishInk }}>{t('history.today')}</Text>
          </Pressable>}
      </View>
    </SafeAreaView>
  </GestureHandlerRootView>;
}
