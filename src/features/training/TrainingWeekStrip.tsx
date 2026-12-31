import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useCallback, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable as DateButton, StyleSheet, Text, View } from 'react-native';
import type { PlanDetail } from '@/api/domains/plans';
import { font, radius, spacing, useColors, type Colors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { dayCode } from '@/domain/plan/sequence';
import { calendarSource, type CalendarPage, type TrainingCalendarCell, type trainingWeekStrip } from '@/domain/plan/week-strip';
import { useTheme } from '@/design/theme';
import { t } from '@/i18n';
import { weekDateLabel } from './week-date-label';
import { useReducedMotion } from '@/design/useReducedMotion';

function weekPager(navigate: (direction: -1 | 1) => void) {
  // Grant zeroes dx/dy, so retain the horizontal movement that won the responder.
  let initialX = 0, initialY = 0;
  return PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => {
      if (Math.abs(dx) <= 12 || Math.abs(dx) <= Math.abs(dy) * 1.5) return false;
      initialX = dx;
      initialY = dy;
      return true;
    },
    onPanResponderRelease: (_, gesture) => {
      const dx = initialX + gesture.dx, dy = initialY + gesture.dy;
      if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.5) navigate(dx > 0 ? -1 : 1);
    },
  });
}

export function TrainingWeekStrip({ plan, strip, remainingByDay, onSelect, onPage, onOpenCalendar, onHold, readOnly = false, onPreviousPlan, onNextPlan }: {
  onPage?: (page: CalendarPage) => void;
  onOpenCalendar?: (id: string) => void;
  onHold?: (held: boolean) => void;
  readOnly?: boolean;
  onPreviousPlan?: () => void;
  onNextPlan?: () => void;
  plan: PlanDetail;
  remainingByDay?: ReadonlyMap<string, number>;
  strip: ReturnType<typeof trainingWeekStrip>;
  onSelect: (id: string) => void;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { week, previousPage, nextPage } = strip;
  const [rowWidth, setRowWidth] = useState(0);
  const reduced = useReducedMotion();
  const touch = useRef<{ x: number; y: number; cancelled: boolean } | null>(null);
  const enabled = !!(plan.date_window && !readOnly && onOpenCalendar);
  const navigate = useCallback((direction: -1 | 1) => {
    const target = direction === -1 ? previousPage : nextPage;
    if (!target) (direction === -1 ? onPreviousPlan : onNextPlan)?.();
    else if (onPage) onPage(target);
    else if (target.dayID) onSelect(target.dayID);
  }, [nextPage, previousPage, onPage, onSelect, onPreviousPlan, onNextPlan]);
  const pan = useMemo(() => weekPager(navigate), [navigate]);
  const unitWidth = rowWidth > 0 ? (rowWidth - spacing.point2 * 6) / 7 : spacing.minimumHitTarget;
  if (!week) return null;
  // The selection ring extends 4dp beyond the circle. Leave space for it on narrow screens.
  const circle = Math.max(24, Math.min(36, Math.floor(unitWidth - 5)));
  const dateArea = { height: circle + 8, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' } as const;
  // Older snapshots can have more than one workout on a date.
  const extraDays = week.calendarCells.map(cell => cell.kind === 'training'
    ? week.cells.filter(other => other.date === cell.date && other.day.id !== cell.day.id) : []);
  const renderCell = (cell: TrainingCalendarCell, extraRow = 0) => {
    const source = enabled ? calendarSource(strip, cell.kind === 'training' ? cell.day.id : undefined) : undefined;
    const open = source ? () => onOpenCalendar?.(source.day.id) : undefined;
    const training = cell.kind === 'training' ? cell : undefined;
    const selected = training?.isSelected;
    const skipped = training?.day.skip?.status === 'approved';
    const pending = plan.day_skip_enabled && training?.day.skip?.status === 'pending';
    const remaining = training?.status === 'done' ? remainingByDay?.get(training.day.id) ?? 0 : 0;
    const weekday = weekDateLabel(cell.date, true);
    const number = Number(cell.date.slice(-2));
    const original = training?.day.coach_date;
    const label = training ? [
      training.isBehind && !skipped ? t('student.trainingWeekStrip.behindAccessibility', [`${dayCode(training.day, plan.days)}, ${weekday}`])
        : `${dayCode(training.day, plan.days)}, ${weekDateLabel(cell.date)}`,
      original && original !== cell.date ? t('weekDates.original', [weekDateLabel(original, true)]) : '',
      skipped ? t('daySkip.approved') : pending ? t('daySkip.waiting') : '',
      remaining ? t('training.finish.open', [remaining]) : '',
    ].filter(Boolean).join(', ') : t(cell.kind === 'rest' && cell.original ? 'weekDates.original' : 'student.trainingWeekStrip.restAccessibility', [weekday]);
    return <DateButton key={extraRow || cell.weekday} accessible testID={'week-cell-' + cell.date + (extraRow ? '-' + extraRow : '')}
      accessibilityRole={training || open ? 'button' : undefined} accessibilityLabel={label}
      accessibilityState={{ selected }}
      accessibilityActions={open ? [{ name: 'changeDate', label: t('weekDates.changeDate') }] : undefined}
      onAccessibilityAction={open ? event => {
        if (event.nativeEvent.actionName === 'changeDate') open();
        else if (event.nativeEvent.actionName === 'activate' && training) onSelect(training.day.id);
      } : undefined}
      onPressIn={({ nativeEvent }) => { touch.current = { x: nativeEvent.pageX, y: nativeEvent.pageY, cancelled: false }; }}
      onPressMove={({ nativeEvent }) => {
        const start = touch.current;
        if (start && Math.hypot(nativeEvent.pageX - start.x, nativeEvent.pageY - start.y) > 10) start.cancelled = true;
      }}
      delayLongPress={400} onLongPress={open ? () => { if (!touch.current?.cancelled) open(); } : undefined}
      onPress={() => { if (training && !touch.current?.cancelled) onSelect(training.day.id); }}
      style={({ pressed }) => [styles.day, extraRow > 0 && { minHeight: spacing.minimumHitTarget, paddingVertical: 0 },
        pressed && open && !reduced && { transform: [{ scale: 1.08 }] }]}>
      {!extraRow && <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
        style={[styles.date, selected && styles.currentWeekday]}>{weekday}</Text>}
      <View style={dateArea}>
        {cell.kind === 'rest' ? <>
          {cell.original && <View pointerEvents="none" style={{ position: 'absolute', width: circle, height: circle,
            borderRadius: circle / 2, borderWidth: 1.5, borderColor: colors.textGhost }} />}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.restLabel}>{number}</Text>
        </> : <View testID={`week-day-circle-${cell.day.id}`} style={{ width: circle, height: circle, borderRadius: circle / 2,
          alignItems: 'center', justifyContent: 'center', backgroundColor: skipped ? colors.borderHairline : pending ? colors.surfaceCard : scheme === 'dark' ? colors.textPrimary : colors.gold200 }}>
            {pending && <View style={{ ...StyleSheet.absoluteFill, borderWidth: 1.5, borderColor: colors.goldMuted, borderRadius: circle / 2 }} />}
            {selected ? <View testID="week-day-ring" pointerEvents="none" style={{ position: 'absolute', top: -4, right: -4, bottom: -4, left: -4, borderRadius: circle / 2 + 4, borderWidth: 2, borderColor: colors.gold500 }} /> : null}
            <Text style={{ ...font.mono(circle >= 30 ? 15 : 13, 'semibold'), color: skipped ? colors.textMuted : pending ? colors.goldText : scheme === 'dark' ? colors.bgBase : colors.gold900 }}>{number}</Text>
            {skipped || pending ? <View style={{ position: 'absolute', right: -4, bottom: -4, width: 17, height: 17,
              borderRadius: 9, borderWidth: 2, borderColor: colors.bgBase, alignItems: 'center', justifyContent: 'center',
              backgroundColor: skipped ? colors.textMuted : colors.gold500 }}>
              <MaterialCommunityIcons name={skipped ? 'skip-next-outline' : 'clock-outline'} size={11} color={colors.inkOnCTAFill} />
            </View> : remaining ? <View testID={'week-open-' + cell.day.id} style={{ position: 'absolute', right: -5, bottom: -5,
              minWidth: 19, minHeight: 19, paddingHorizontal: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceCard,
              borderWidth: 1.5, borderColor: colors.gold500, alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.2} style={{ ...font.mono(11, 'bold'), color: colors.goldText }}>{remaining}</Text>
            </View> : cell.status === 'done' ? <View style={{ position: 'absolute', right: -2, bottom: -2, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.success, borderWidth: 2, borderColor: colors.bgBase, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="check" size={11} color={colors.inkOnCTAFill} /></View> : null}
          </View>}
      </View>
    </DateButton>;
  };
  const arrow = (side: -1 | 1) => {
    const left = side === -1;
    const disabled = left ? !(previousPage || onPreviousPlan) : !(nextPage || onNextPlan);
    return <Pressable accessibilityRole="button"
      accessibilityLabel={t(left ? 'student.trainingWeekStrip.previous' : 'student.trainingWeekStrip.next')}
      accessibilityState={{ disabled }} disabled={disabled} onPress={() => navigate(side)}
      style={[styles.arrow, (left ? { paddingLeft: spacing.base } : { paddingRight: spacing.base })]}>
      <View style={{ marginTop: 18, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name={left ? 'chevron-left' : 'chevron-right'} size={spacing.lg}
          color={disabled ? colors.textDisabled : colors.textPrimary} />
      </View>
    </Pressable>;
  };
  return <View style={styles.strip} onTouchStart={() => onHold?.(true)} onTouchEnd={() => onHold?.(false)}
    onTouchCancel={() => onHold?.(false)} {...(!readOnly ? pan.panHandlers : {})}>
    {!readOnly && arrow(-1)}
    <View testID="week-calendar" style={styles.calendar} onLayout={event => {
      setRowWidth(event.nativeEvent.layout.width);
    }}>
      <View style={styles.days}>{week.calendarCells.map(cell => renderCell(cell))}</View>
      {extraDays.some(days => days.length) && <View style={styles.days}>
        {extraDays.map((days, index) => <View key={index} style={{ flex: 1 }}>
          {days.map((day, row) => renderCell({ ...day, kind: 'training', weekday: week.calendarCells[index].weekday }, row + 1))}
        </View>)}
      </View>}
    </View>
    {!readOnly && arrow(1)}
  </View>;
}

const createStyles = (colors: Colors) => StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'stretch' },
  // The parent bleeds the strip to the screen edges: 16dp of page gutter plus the 28dp arrow column
  // (iOS TrainingWeekArrow) make one 44dp-wide target that lies fully inside its parents.
  arrow: { width: spacing.minimumHitTarget, minHeight: spacing.xxxl, alignItems: 'center', justifyContent: 'center' },
  calendar: { flex: 1, minWidth: 0 },
  days: { flexDirection: 'row', gap: spacing.point2 },
  day: { flex: 1, minWidth: 0, minHeight: spacing.xxxl, paddingHorizontal: spacing.zero, paddingVertical: spacing.xs, gap: spacing.point2, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: colors.bgBase },
  restLabel: { ...font.body(10), color: colors.textMuted, textAlign: 'center', alignSelf: 'stretch' },
  date: { ...font.body(11), lineHeight: 16, letterSpacing: 0.7, color: colors.textMuted, textAlign: 'center', alignSelf: 'stretch' },
  currentWeekday: { ...font.body(10, 'bold'), color: colors.goldText },
});
