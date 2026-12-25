import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';
import type { PlanDetail } from '@/api/domains/plans';
import { font, radius, spacing, useColors, type Colors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { dayCode } from '@/domain/plan/sequence';
import { calendarPage, trainingDateTargets, type CalendarPage, type TrainingCalendarCell, type trainingWeekStrip } from '@/domain/plan/week-strip';
import { useTheme } from '@/design/theme';
import { t } from '@/i18n';
import { weekDateLabel } from './week-date-label';
import { useReducedMotion } from '@/design/useReducedMotion';
import { ARROW_WIDTH, TURN_MS, useWeekDrag } from './useWeekDrag';

export function TrainingWeekStrip({ plan, strip, remainingByDay, onSelect, onPage, onMove, onLock, onHold, readOnly = false, onPreviousPlan, onNextPlan }: {
  onPage?: (page: CalendarPage) => void;
  onMove?: (day: string, date: string) => void;
  onLock?: (locked: boolean) => void;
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
  const enabled = !!(plan.date_window && !readOnly && onMove);
  const targetsByDay = useMemo(() => new Map(enabled && strip.week ? strip.week.cells
    .filter(cell => cell.status !== 'done').map(cell => [cell.day.id, trainingDateTargets(strip, cell.day.id)]) : []), [enabled, strip]);
  const navigate = useCallback((direction: -1 | 1) => {
    const target = direction === -1 ? previousPage : nextPage;
    if (!target) (direction === -1 ? onPreviousPlan : onNextPlan)?.();
    else if (onPage) onPage(target);
    else if (target.dayID) onSelect(target.dayID);
  }, [nextPage, previousPage, onPage, onSelect, onPreviousPlan, onNextPlan]);
  const swipe = useCallback((dx: number, dy: number) => {
    if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.5) navigate(dx > 0 ? -1 : 1);
  }, [navigate]);
  const pan = useMemo(() => PanResponder.create({
    // Claim only deliberate horizontal movement; taps and vertical scrolling stay native.
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
    onPanResponderRelease: (_, gesture) => swipe(gesture.dx, gesture.dy),
  }), [swipe]);
  const unitWidth = rowWidth > 0 ? (rowWidth - spacing.point2 * 6) / 7 : spacing.minimumHitTarget;
  const drag = useWeekDrag(rowWidth, unitWidth + spacing.point2, onSelect, swipe, readOnly ? undefined : onMove, onLock);
  if (!week) return null;
  // The selection ring extends 4dp beyond the circle. Leave space for it on narrow screens.
  const circle = Math.max(24, Math.min(36, Math.floor(unitWidth - 5)));
  const dateArea = { height: circle + 8, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' } as const;
  const cells = strip.cells;
  const page = drag.active ? calendarPage(cells, drag.active.page) : week.calendarCells;
  // Older snapshots could contain more than one workout on a date. Keep seven columns
  // and let the athlete select the other workout without replacing the primary responder.
  const away = drag.active && drag.active.page !== week.monday;
  const extraDays = week.calendarCells.map(cell => cell.kind === 'training'
    ? week.cells.filter(other => other.date === cell.date && other.day.id !== cell.day.id) : []);
  const changes = drag.over ? drag.active?.targets?.moves.get(drag.over) : undefined;
  // Keep the same seven native responders mounted even when a weekday switches between training and rest.
  const renderCell = (cell: TrainingCalendarCell, index: number, extraRow = 0) => {
    const dateValue = new Date(`${cell.date}T00:00:00Z`);
    const weekday = weekDateLabel(cell.date, true);
    const date = `${dateValue.getUTCMonth() + 1}/${dateValue.getUTCDate()}`;

    const weekdayText = <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.date, cell.kind === 'training' && cell.isSelected && styles.currentWeekday]}>{weekday}</Text>;
    const available = drag.active?.targets?.moves.has(cell.date);
    const over = !extraRow && drag.over === cell.date;
    const preview = changes?.some(change => change.to_date === cell.date);
    const dimmed = drag.active && !available && drag.active.source.date !== cell.date;
    const style = [styles.day, extraRow > 0 && { minHeight: spacing.minimumHitTarget, paddingVertical: 0 }, dimmed && { opacity: 0.45 }];
    if (cell.kind === 'rest') {
      const original = cell.original;
      return <View key={cell.weekday} accessible {...(enabled ? drag.handlers(index, cell) : {})}
        accessibilityLabel={original ? t('weekDates.original', [weekday]) : t('student.trainingWeekStrip.restAccessibility', [weekday])}
        style={style}>
        {weekdayText}
        <View style={dateArea}>
          {available || original || preview ? <View pointerEvents="none" testID={over ? 'week-over-' + cell.date : preview ? 'week-preview-' + cell.date : undefined}
            style={{ position: 'absolute', width: circle, height: circle, borderRadius: circle / 2,
              borderWidth: over ? 2 : 1.5, borderColor: available ? colors.gold500 : colors.textGhost,
              opacity: available && !preview ? 0.6 : 1, backgroundColor: over || preview ? colors.gold200 : 'transparent' }} /> : null}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
            style={[styles.restLabel, (over || preview) && { ...font.mono(circle >= 30 ? 15 : 13, 'semibold'), color: colors.gold900 }]}>{dateValue.getUTCDate()}</Text>
        </View>
      </View>;
    }
    const { day, status: dayStatus, isSelected, isBehind } = cell;
    const remaining = dayStatus === 'done' ? remainingByDay?.get(day.id) ?? 0 : 0;
    const lifted = drag.floating?.kind === 'training' && drag.floating.day.id === day.id;
    const targets = targetsByDay.get(day.id);
    const original = day.coach_date && day.coach_date !== cell.date
      ? t('weekDates.original', [weekDateLabel(day.coach_date, true)]) : '';
    const label = isBehind
      ? t('student.trainingWeekStrip.behindAccessibility', [`${dayCode(day, plan.days)}, ${weekday}`])
      : `${dayCode(day, plan.days)}, ${weekday} ${date}`;
    const Cell = enabled ? View : Pressable;
    const rowTop = extraRow ? spacing.xxxl + (extraRow - 1) * spacing.minimumHitTarget : 0;
    return <Cell key={extraRow || cell.weekday} accessible {...(enabled ? drag.handlers(index, cell, targets, rowTop) : {
      onPress: () => onSelect(day.id),
    })} accessibilityRole="button"
      accessibilityLabel={[label, original, remaining ? t('training.finish.open', [remaining]) : ''].filter(Boolean).join(', ')}
      accessibilityActions={enabled ? [{ name: 'activate' }, ...Array.from(targets?.moves.keys() ?? [], name => ({
        name, label: t('weekDates.move', [weekDateLabel(name)]),
      }))] : undefined}
      onAccessibilityAction={enabled ? event => {
        const action = event.nativeEvent.actionName;
        if (action === 'activate') onSelect(day.id);
        else if (targets?.moves.has(action)) onMove?.(day.id, action);
      } : undefined}
      accessibilityState={{ selected: isSelected }}
      style={style}>
      <Animated.View pointerEvents={enabled ? 'none' : 'auto'} style={{ alignItems: 'center', gap: spacing.point2,
        transform: [{ translateX: drag.shaking === index ? drag.shake : 0 }] }}>
        {!extraRow && weekdayText}
        <View style={dateArea}>
          <View testID={`week-day-circle-${day.id}`} style={{ width: circle, height: circle, borderRadius: circle / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: lifted ? 'transparent' : over ? colors.gold200 : scheme === 'dark' ? colors.textPrimary : colors.gold200 }}>
            {over && <View testID={'week-over-' + cell.date} style={{ position: 'absolute', width: circle + 4, height: circle + 4,
              borderRadius: circle / 2 + 2, borderWidth: 2, borderColor: colors.gold500 }} />}
            {isSelected && !lifted && !over ? <View testID="week-day-ring" pointerEvents="none" style={{ position: 'absolute', top: -4, right: -4, bottom: -4, left: -4, borderRadius: circle / 2 + 4, borderWidth: 2, borderColor: colors.gold500 }} /> : null}
            <Text style={{ ...font.mono(circle >= 30 ? 15 : 13, 'semibold'), color: lifted ? colors.textDisabled : over ? colors.gold900 : scheme === 'dark' ? colors.bgBase : colors.gold900 }}>{dateValue.getUTCDate()}</Text>
            {remaining ? <View testID={'week-open-' + day.id} style={{ position: 'absolute', right: -5, bottom: -5,
              minWidth: 19, minHeight: 19, paddingHorizontal: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceCard,
              borderWidth: 1.5, borderColor: colors.gold500, alignItems: 'center', justifyContent: 'center' }}>
              <Text maxFontSizeMultiplier={1.2} style={{ ...font.mono(11, 'bold'), color: colors.goldText }}>{remaining}</Text>
            </View> : dayStatus === 'done' ? <View style={{ position: 'absolute', right: -2, bottom: -2, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.success, borderWidth: 2, borderColor: colors.bgBase, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="check" size={11} color={colors.inkOnCTAFill} /></View> : null}
          </View>
        </View>
      </Animated.View>
    </Cell>;
  };
  const arrow = (side: -1 | 1) => {
    const left = side === -1;
    const disabled = left ? !(previousPage || onPreviousPlan) : !(nextPage || onNextPlan);
    const hot = drag.hot(side);
    return <Pressable accessibilityRole="button"
      accessibilityLabel={t(left ? 'student.trainingWeekStrip.previous' : 'student.trainingWeekStrip.next')}
      accessibilityState={{ disabled }} disabled={disabled} onPress={() => navigate(side)}
      style={[styles.arrow, !drag.active && (left ? { paddingLeft: spacing.base } : { paddingRight: spacing.base })]}>
      <View style={{ marginTop: 18, alignItems: 'center', justifyContent: 'center' }}>
        {hot && <TurnRing side={left ? 'left' : 'right'} charging={drag.charging(side)} />}
        <MaterialCommunityIcons name={left ? 'chevron-left' : 'chevron-right'} size={spacing.lg}
          color={hot ? colors.gold900 : drag.active || disabled ? colors.textDisabled : colors.textPrimary} />
      </View>
    </Pressable>;
  };
  return <View style={styles.strip} onTouchStart={() => onHold?.(true)} onTouchEnd={() => onHold?.(false)}
    onTouchCancel={() => onHold?.(false)} {...(!readOnly && !enabled ? pan.panHandlers : {})}>
    {!readOnly && arrow(-1)}
    <View testID="week-calendar" style={styles.calendar} onLayout={event => {
      setRowWidth(event.nativeEvent.layout.width);
      drag.setHeight(event.nativeEvent.layout.height);
    }}>
      <View style={styles.days}>{page.map((cell, index) => renderCell(cell, index))}</View>
      {extraDays.some(days => days.length) && <View style={[styles.days, away && { opacity: 0 }]}
        importantForAccessibility={away ? 'no-hide-descendants' : 'auto'}>
        {extraDays.map((days, index) => <View key={index} style={{ flex: 1 }}>
          {days.map((day, row) => renderCell({ ...day, kind: 'training', weekday: week.calendarCells[index].weekday }, index, row + 1))}
        </View>)}
      </View>}
      {drag.floating && <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0,
        transform: drag.position.getTranslateTransform(), width: 46, height: 46, borderRadius: 23, borderWidth: 2,
        borderColor: colors.gold500, backgroundColor: colors.gold200, elevation: 8, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ ...font.mono(15, 'bold'), color: colors.gold900 }}>{Number(drag.floating.date.slice(-2))}</Text>
      </Animated.View>}
    </View>
    {!readOnly && arrow(1)}
  </View>;
}

function TurnRing({ side, charging }: { side: string; charging: boolean }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [charge] = useState(() => new Animated.Value(0));
  useEffect(() => {
    charge.setValue(0);
    if (!charging || reduced) return;
    const animation = Animated.timing(charge, { toValue: 1, duration: TURN_MS, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [charge, charging, reduced]);
  return <Animated.View testID={'week-turn-' + side} style={{ position: 'absolute', width: 36, height: 36, borderRadius: 18,
    borderWidth: charging ? 2 : 1, borderColor: colors.gold500, backgroundColor: charging ? colors.gold300 : colors.gold200,
    transform: [{ scale: charge.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] }) }] }} />;
}

const createStyles = (colors: Colors) => StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'stretch' },
  // The parent bleeds the strip to the screen edges: 16dp of page gutter plus the 28dp arrow column
  // (iOS TrainingWeekArrow) make one 44dp-wide target that lies fully inside its parents.
  arrow: { width: ARROW_WIDTH, minHeight: spacing.xxxl, alignItems: 'center', justifyContent: 'center' },
  calendar: { flex: 1, minWidth: 0 },
  days: { flexDirection: 'row', gap: spacing.point2 },
  day: { flex: 1, minWidth: 0, minHeight: spacing.xxxl, paddingHorizontal: spacing.zero, paddingVertical: spacing.xs, gap: spacing.point2, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: colors.bgBase },
  restLabel: { ...font.body(10), color: colors.textMuted, textAlign: 'center', alignSelf: 'stretch' },
  date: { ...font.body(11), lineHeight: 16, letterSpacing: 0.7, color: colors.textMuted, textAlign: 'center', alignSelf: 'stretch' },
  currentWeekday: { ...font.body(10, 'bold'), color: colors.goldText },
});
