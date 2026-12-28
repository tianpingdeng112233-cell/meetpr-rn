import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';
import { font, radius, useColors } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';
import { calendarPreview, resetTrainingDates, trainingDateTargets, type TrainingWeekCell, type trainingWeekStrip, type WeekDateChange } from '@/domain/plan/week-strip';
import { getLocale, t } from '@/i18n';
import { Modal } from '@/navigation/student-visibility';
import { weekDateLabel } from './week-date-label';
import type { WeekDateSession } from './week-dates';

const ROW = 56;
const CIRCLE = 44;
const code = (cell: TrainingWeekCell) => `W${cell.day.week_number}D${cell.ordinal}`;

const defaultTiming = { lead: 380, follow: 340, gap: 110, pause: 260, limit: 1800 };

type Props = {
  timing?: typeof defaultTiming;
  strip: ReturnType<typeof trainingWeekStrip>;
  source: TrainingWeekCell;
  session: WeekDateSession;
  onCancel: () => void;
  onConfirm: (changes: WeekDateChange[]) => void;
};

// Each changed workout owns one native transform. A new path unmounts the previous
// one immediately. The only JS update is the date swap when the circle lands.
function CalendarCircle({ from, to, columnWidth, delay, duration, selected, changed, done, dimmed, departure, children }: {
  from: number; to: number; columnWidth: number; delay: number; duration: number;
  selected: boolean; changed: boolean; done: boolean; dimmed: boolean; departure?: ReactNode; children: ReactNode;
}) {
  const colors = useColors();
  const [progress] = useState(() => new Animated.Value(0));
  const [landed, setLanded] = useState(from === to || duration === 0);
  useEffect(() => {
    if (landed) return;
    const animation = Animated.timing(progress, { toValue: 1, duration, delay,
      easing: Easing.bezier(.45, .05, .2, 1), useNativeDriver: true, isInteraction: false });
    animation.start(({ finished }) => { if (finished) setLanded(true); });
    return () => animation.stop();
  }, [delay, duration, landed, progress]);
  const delta = (distance: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] });
  return <Animated.View style={[styles.circle, { position: 'absolute', left: `${(to % 7 + .5) * 100 / 7}%`,
    top: Math.floor(to / 7) * ROW + (ROW - CIRCLE) / 2, marginLeft: -CIRCLE / 2,
    backgroundColor: colors.gold200, opacity: dimmed ? 0.55 : 1,
    borderWidth: selected ? 2.5 : changed || !landed ? 1.5 : 0, borderColor: selected ? colors.gold500 : colors.gold400 },
    !landed && { zIndex: selected ? 3 : 2, elevation: 6, transform: [
      { translateX: delta((from % 7 - to % 7) * columnWidth) },
      { translateY: delta((Math.floor(from / 7) - Math.floor(to / 7)) * ROW) },
    ] }]}>
    {landed ? children : departure}
    {done && <View style={[styles.tick, { backgroundColor: colors.success, borderColor: colors.surfaceCard }]}>
      <MaterialCommunityIcons name="check" size={11} color={colors.inkOnCTAFill} />
    </View>}
  </Animated.View>;
}

export function TrainingDateCalendar({ strip, source, session, onCancel, onConfirm, timing = defaultTiming }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const heading = useRef<Text>(null);
  const scroll = useRef<ScrollView>(null);
  const opening = useRef({ height: 0, content: 0, positioned: false });
  const reduced = useReducedMotion();
  const [columnWidth, setColumnWidth] = useState(0);
  const [previous, setPrevious] = useState<Map<string, string>>();
  const shift = useStore(session.state, state => state.shiftRest);
  const reset = useMemo(() => resetTrainingDates(strip.cells), [strip.cells]);
  const [base, setBase] = useState(strip.cells);
  const [picked, setPicked] = useState<string>();
  const [warning, setWarning] = useState(0);
  const baseDate = base.find(cell => cell.day.id === source.day.id)!.date;
  const targets = useMemo(() => trainingDateTargets({ ...strip, cells: base }, source.day.id, shift), [base, strip, source.day.id, shift]);
  const { dates, moves, blockedByNextPlan } = targets;
  const { positions, changes } = calendarPreview(strip.cells, base, picked ? moves.get(picked) : undefined);
  const original = new Set(changes.map(day => day.from_date));
  const shown = new Map(strip.cells.map(cell => [positions.get(cell.day.id)!, cell]));
  const destination = positions.get(source.day.id)!;
  shown.set(destination, source);
  const canReset = reset.some(cell => cell.date !== positions.get(cell.day.id));
  const changed = destination !== source.date;
  const from = weekDateLabel(source.date, changed ? 'date' : false);
  const title = code(source) + ' ' + from;
  const next = changed ? ' → ' + weekDateLabel(destination) : '';
  const locale = getLocale();
  const month = useMemo(() => new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }), [locale]);

  // Android can clamp scrollTo before the rows are measured. Later title wraps
  // must not reset the user's scroll position.
  const showSource = () => {
    const grid = opening.current;
    if (grid.positioned || !grid.height || !grid.content) return;
    grid.positioned = true;
    const bottom = (Math.floor(dates.indexOf(source.date) / 7) + 1) * ROW;
    if (bottom > grid.height) scroll.current?.scrollTo({ y: bottom - grid.height + 6, animated: false });
  };

  const choose = (date: string) => {
    if (blockedByNextPlan.has(date)) { setWarning(n => n + 1); return; }
    if (date !== baseDate && !moves.has(date)) return;
    setWarning(0);
    setPrevious(positions);
    setPicked(date === baseDate ? undefined : date);
  };
  const toggle = () => {
    setPrevious(positions);
    setWarning(0);
    if (picked && !trainingDateTargets({ ...strip, cells: base }, source.day.id, !shift).moves.has(picked)) {
      setPicked(undefined);
      setWarning(1);
    }
    void session.setShiftRest(!shift);
  };
  useEffect(() => {
    if (!warning) return;
    const timer = setTimeout(() => setWarning(0), 2600);
    return () => clearTimeout(timer);
  }, [warning]);
  useEffect(() => {
    if (previous) AccessibilityInfo.announceForAccessibility(title + next);
  }, [title, next, previous]);

  const today = t('designSystem.day.today');
  const number = (date: string, training: boolean, enabled = true) => {
    const first = date.endsWith('-01');
    const isToday = date === strip.today;
    const size = first && isToday ? 14 : first || isToday ? 16 : 18;
    return <>
      {first && <Text allowFontScaling={false} style={[styles.caption, { color: training ? colors.gold900 : colors.textMuted }]}>
        {month.format(new Date(date + 'T00:00:00Z'))}
      </Text>}
      <Text maxFontSizeMultiplier={first || isToday ? 1.05 : 1.35} style={{ ...font.mono(size, training ? 'semibold' : 'medium'),
        lineHeight: size + 2, includeFontPadding: false, color: training ? colors.gold900 : enabled ? colors.textPrimary : colors.textDisabled }}>
        {Number(date.slice(-2))}
      </Text>
      {isToday && <Text allowFontScaling={false} style={[styles.caption, { color: training ? colors.gold900 : colors.goldText }]}>{today}</Text>}
    </>;
  };
  const indices = new Map(dates.map((date, i) => [date, i]));
  const moving = reduced || !previous ? [] : strip.cells.filter(({ day }) => {
    const before = previous.get(day.id)!;
    const after = positions.get(day.id)!;
    return before !== after && indices.has(before) && indices.has(after);
  }).sort((a, b) => Number(b === source) - Number(a === source));
  const gap = Math.min(timing.gap, Math.floor((timing.limit - timing.pause - timing.follow) / Math.max(1, moving.length - 1)));
  const renderCircle = (cell: TrainingWeekCell) => {
    const date = positions.get(cell.day.id)!;
    const to = indices.get(date);
    if (to === undefined || shown.get(date) !== cell) return null;
    const index = moving.indexOf(cell);
    const before = index < 0 ? date : previous!.get(cell.day.id)!;
    const selected = cell === source;
    const done = cell.status === 'done';
    return <CalendarCircle key={cell.day.id + before + date} from={indices.get(before)!} to={to}
      columnWidth={columnWidth} selected={selected} changed={cell.date !== date} done={done}
      dimmed={!selected && !done && date !== baseDate && !moves.has(date)}
      delay={index <= 0 ? 0 : timing.pause + index * gap} duration={selected ? timing.lead : timing.follow}
      departure={index >= 0 && number(before, true)}>
      {number(date, true)}
    </CalendarCircle>;
  };
  const renderDate = (date: string) => {
    const cell = shown.get(date);
    const selected = cell === source;
    const done = cell?.status === 'done';
    const enabled = date === baseDate || moves.has(date);
    const label = [weekDateLabel(date), date === strip.today && today, cell && code(cell),
      cell && t(done ? 'designSystem.day.completed' : 'designSystem.day.plannedButIncomplete')].filter(Boolean).join(', ');
    return <Pressable key={date} testID={'calendar-date-' + date} accessibilityRole="button"
      accessibilityLabel={label} accessibilityState={{ selected, disabled: !enabled }}
      disabled={!enabled && !blockedByNextPlan.has(date) ? true : undefined} onPress={() => choose(date)}
      style={styles.cell}>
      <View style={[styles.circle, { borderColor: colors.textGhost, borderWidth: !cell && original.has(date) ? 1.5 : 0 }]}>
        {(!cell || moving.includes(cell)) && number(date, false, enabled)}
      </View>
    </Pressable>;
  };

  return <Modal transparent visible statusBarTranslucent animationType="none" onRequestClose={onCancel}
    onShow={() => { if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus'); }}>
    <View style={{ flex: 1, paddingTop: Math.max(50, insets.top + 8), paddingBottom: insets.bottom + 8, paddingHorizontal: 8 }}>
      <Pressable testID="calendar-backdrop" accessible={false} onPress={onCancel}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.ctaFill, opacity: 0.23 }]} />
      <View accessibilityViewIsModal style={[styles.card, { backgroundColor: colors.surfaceCard }]}>
        <View style={styles.titleRow}>
          <Text ref={heading} accessible accessibilityRole="header" accessibilityLabel={title + next} maxFontSizeMultiplier={1.4}
            style={{ ...font.body(17, 'semibold'), flex: 1, color: colors.textPrimary }}>
            {code(source)}  <Text style={{ ...font.body(17), color: colors.textMuted }}>{from}</Text>
            <Text style={{ color: colors.goldText }}>{next}</Text>
          </Text>
          {canReset && <Pressable accessibilityRole="button" accessibilityLabel={t('weekDates.reset')}
            style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => {
              const limit = strip.window?.to;
              if (limit && reset.some((cell, i) => cell.date !== strip.cells[i].date && cell.date > limit)) {
                setWarning(n => n + 1);
                return;
              }
              setPrevious(positions);
              setBase(reset);
              setPicked(undefined);
              setWarning(0);
            }}>
            <View style={[styles.reset, { backgroundColor: colors.goldSoft }]}>
              <MaterialCommunityIcons name="undo" color={colors.goldText} size={18} />
              <Text maxFontSizeMultiplier={1.25} style={{ ...font.body(16, 'semibold'), color: colors.goldText }}>{t('weekDates.reset')}</Text>
            </View>
          </Pressable>}
        </View>
        <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', marginBottom: 4 }}>
          {dates.slice(0, 7).map(date => <Text key={date} maxFontSizeMultiplier={1.35} numberOfLines={1} adjustsFontSizeToFit
            style={{ flex: 1, textAlign: 'center', ...font.body(12.5), color: colors.textMuted }}>{weekDateLabel(date, true)}</Text>)}
        </View>
        <ScrollView ref={scroll} removeClippedSubviews={false} style={{ flexGrow: 0, flexShrink: 1, maxHeight: 450 }} showsVerticalScrollIndicator={false}
          onContentSizeChange={(_, height) => {
            opening.current.content = height;
            showSource();
          }}
          onLayout={({ nativeEvent: { layout } }) => {
            setColumnWidth(layout.width / 7);
            opening.current.height = layout.height;
            showSource();
          }}>
          {Array.from({ length: dates.length / 7 }, (_, row) => <View key={row} style={{ flexDirection: 'row' }}>
            {dates.slice(row * 7, row * 7 + 7).map(renderDate)}
          </View>)}
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
            {strip.cells.map(renderCircle)}
          </View>
        </ScrollView>
        <Pressable accessibilityRole="switch" accessibilityState={{ checked: shift }} accessibilityLabel={t('weekDates.shiftRest')}
          style={[styles.toggle, { borderColor: colors.borderHairline }]} onPress={toggle}>
          <Text maxFontSizeMultiplier={1.5} style={{ ...font.body(17, 'semibold'), flexShrink: 1, color: colors.textPrimary }}>{t('weekDates.shiftRest')}</Text>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <Switch value={shift} trackColor={{ true: colors.gold500, false: colors.textGhost }} thumbColor={colors.inkOnCTAFill} />
          </View>
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 10, marginHorizontal: 6 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('designSystem.action.cancel')} onPress={onCancel}
            style={[styles.action, { borderWidth: 1.5, borderColor: colors.textGhost }]}>
            <Text maxFontSizeMultiplier={1.6} style={{ ...font.body(17, 'semibold'), color: colors.textPrimary }}>{t('designSystem.action.cancel')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('designSystem.action.confirm')} disabled={!changes.length}
            onPress={() => { if (changes.length) onConfirm(changes); }}
            style={[styles.action, { backgroundColor: changes.length ? colors.gold500 : colors.borderDefault }]}>
            <Text maxFontSizeMultiplier={1.6} style={{ ...font.body(17, 'semibold'), color: changes.length ? colors.inkOnCTAFill : colors.textDisabled }}>
              {t('designSystem.action.confirm')}
            </Text>
          </Pressable>
        </View>
      </View>
      {warning > 0 && <View key={warning} pointerEvents="none" style={[styles.hint, { top: insets.top + 8, backgroundColor: colors.textPrimary }]}>
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ ...font.body(14, 'medium'), color: colors.surfaceCard }}>{t('weekDates.nextPlan')}</Text>
      </View>}
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  card: { flexShrink: 1, borderRadius: 26, paddingTop: 12, paddingHorizontal: 8, paddingBottom: 14, elevation: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginLeft: 14, marginRight: 4, marginBottom: 8, gap: 4 },
  reset: { height: 40, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 12, paddingRight: 16 },
  cell: { flex: 1, height: ROW, alignItems: 'center', justifyContent: 'center' },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  tick: { position: 'absolute', right: -3, bottom: -3, width: 16, height: 16, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  caption: { ...font.body(10, 'semibold'), lineHeight: 11, includeFontPadding: false },
  toggle: { minHeight: 52, borderTopWidth: 1, marginTop: 6, marginHorizontal: 6, paddingHorizontal: 8,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  action: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  hint: { position: 'absolute', alignSelf: 'center', maxWidth: '92%', paddingHorizontal: 18, paddingVertical: 11, borderRadius: radius.pill, elevation: 16 },
});
