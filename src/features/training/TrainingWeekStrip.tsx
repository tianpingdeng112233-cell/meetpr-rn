import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useCallback, useMemo, useState } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PlanDetail } from '@/api/domains/plans';
import { font, radius, spacing, useColors, type Colors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { dayCode } from '@/domain/plan/sequence';
import type { trainingWeekStrip } from '@/domain/plan/week-strip';
import { useTheme } from '@/design/theme';
import { getLocale, t } from '@/i18n';
import { weekDateLabel } from './week-date-label';
import { useWeekDrag } from './useWeekDrag';

export function TrainingWeekStrip({ plan, strip, onSelect, onMove, onLock, onHold, readOnly = false, onPreviousPlan, onNextPlan }: {
  onMove?: (day: string, date: string) => void;
  onLock?: (locked: boolean) => void;
  onHold?: (held: boolean) => void;
  readOnly?: boolean;
  onPreviousPlan?: () => void;
  onNextPlan?: () => void;
  plan: PlanDetail;
  strip: ReturnType<typeof trainingWeekStrip>;
  onSelect: (id: string) => void;
}) {
  const colors = useColors();
  const { scheme } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { week, previousDayID, nextDayID } = strip;
  const [rowWidth, setRowWidth] = useState(0);
  const overflow = (week?.calendarCells.length ?? 0) > 7;
  const weekdayFormatter = new Intl.DateTimeFormat(getLocale(), { weekday: 'short', timeZone: 'UTC' });
  const swipe = useCallback((dx: number, dy: number) => {
    if (Math.abs(dx) < 44 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    const target = dx > 0 ? previousDayID : nextDayID;
    if (target) onSelect(target);
    else if (dx > 0) onPreviousPlan?.(); else onNextPlan?.();
  }, [nextDayID, previousDayID, onSelect, onPreviousPlan, onNextPlan]);
  const pan = useMemo(() => PanResponder.create({
    // Claim only deliberate horizontal movement; taps and vertical scrolling stay native.
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
    onPanResponderRelease: (_, gesture) => swipe(gesture.dx, gesture.dy),
  }), [swipe]);
  const visibleWeight = 7;
  const unitWidth = rowWidth > 0 ? (rowWidth - spacing.point2 * 6) / visibleWeight : spacing.minimumHitTarget;
  const drag = useWeekDrag(week, rowWidth, unitWidth + spacing.point2, onSelect, swipe, readOnly ? undefined : onMove, onLock);
  if (!week) return null;
  // The inline arrows take 2 × 28dp from the row, so narrow screens get a smaller circle; the ring
  // (4dp outside the circle) must still clear the neighbouring cell.
  const circle = Math.max(24, Math.min(36, Math.floor(unitWidth - 5)));
  const calendar = week.calendarCells.map((cell, index) => {
    const dateValue = new Date(`${cell.date}T00:00:00Z`);
    const weekday = weekdayFormatter.format(dateValue);
    const date = `${dateValue.getUTCMonth() + 1}/${dateValue.getUTCDate()}`;
    const weight = 1;
    const size = overflow ? { flex: 0, width: unitWidth * weight } : { flex: weight };
    const weekdayText = <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.date, cell.kind === 'training' && cell.isSelected && styles.currentWeekday]}>{weekday}</Text>;
    if (cell.kind === 'rest') {
      const available = drag.floating && week.destinations.includes(cell.date);
      const over = drag.over === cell.date;
      const original = cell.original && drag.enabled;
      return <View key={`rest-${cell.date}`} accessible {...(drag.enabled && !overflow ? drag.handlers(index, cell) : {})}
        accessibilityLabel={original ? t('weekDates.original', [weekday]) : t('student.trainingWeekStrip.restAccessibility', [weekday])}
        style={[styles.day, styles.restDay, size]}>
        {weekdayText}
        <View style={{ alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center' }}>
          {available || original ? <View pointerEvents="none" testID={over ? 'week-over-' + cell.date : undefined}
            style={{ position: 'absolute', width: circle, height: circle, borderRadius: circle / 2,
              borderWidth: over ? 2 : 1.5, borderColor: available ? colors.gold500 : colors.textGhost,
              opacity: available && !over ? 0.6 : 1, backgroundColor: over ? colors.gold200 : 'transparent' }} /> : null}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
            style={[styles.restLabel, over && { color: colors.gold900 }]}>{dateValue.getUTCDate()}</Text>
        </View>
      </View>;
    }
    const { day, status: dayStatus, isSelected, isBehind } = cell;
    const lifted = drag.floating?.kind === 'training' && drag.floating.day.id === day.id;
    const movable = drag.enabled && dayStatus !== 'done';
    const custom = drag.enabled && (!overflow || movable);
    const original = day.coach_date && day.coach_date !== cell.date
      ? t('weekDates.original', [weekDateLabel(day.coach_date, true)]) : '';
    const label = isBehind
      ? t('student.trainingWeekStrip.behindAccessibility', [`${dayCode(day, plan.days)}, ${weekday}`])
      : `${dayCode(day, plan.days)}, ${weekday} ${date}`;
    const Cell = custom ? View : Pressable;
    return <Cell key={day.id} accessible {...(custom ? drag.handlers(index, cell) : {
      onPress: () => onSelect(day.id), onLongPress: drag.enabled ? () => drag.wobble(index) : undefined,
    })} accessibilityRole="button"
      accessibilityLabel={original ? label + ', ' + original : label}
      accessibilityActions={custom ? [{ name: 'activate' }, ...(movable ? week.destinations.map(name => ({
        name, label: t('weekDates.move', [weekDateLabel(name)]),
      })) : [])] : undefined}
      onAccessibilityAction={custom ? event => {
        const action = event.nativeEvent.actionName;
        if (action === 'activate') onSelect(day.id);
        else if (movable && week.destinations.includes(action)) onMove?.(day.id, action);
      } : undefined}
      accessibilityState={{ selected: isSelected }}
      style={[styles.day, size]}>
      <Animated.View pointerEvents={custom ? 'none' : 'auto'} style={{ alignItems: 'center', gap: spacing.point2,
        transform: [{ translateX: drag.shaking === index ? drag.shake : 0 }] }}>
        {weekdayText}
        <View style={{ height: circle + 8, justifyContent: 'center' }}>
          <View testID={`week-day-circle-${day.id}`} style={{ width: circle, height: circle, borderRadius: circle / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: lifted ? 'transparent' : scheme === 'dark' ? colors.textPrimary : colors.gold200 }}>
            {isSelected && !lifted ? <View testID="week-day-ring" pointerEvents="none" style={{ position: 'absolute', top: -4, right: -4, bottom: -4, left: -4, borderRadius: circle / 2 + 4, borderWidth: 2, borderColor: colors.gold500 }} /> : null}
            <Text style={{ ...font.mono(circle >= 30 ? 15 : 13, 'semibold'), color: lifted ? colors.textDisabled : scheme === 'dark' ? colors.bgBase : colors.gold900 }}>{dateValue.getUTCDate()}</Text>
            {dayStatus === 'done' ? <View style={{ position: 'absolute', right: -2, bottom: -2, width: 16, height: 16, borderRadius: 8, backgroundColor: colors.success, borderWidth: 2, borderColor: colors.bgBase, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="check" size={11} color={colors.inkOnCTAFill} /></View> : null}
          </View>
        </View>
      </Animated.View>
    </Cell>;
  });
  return <View style={styles.strip} onTouchStart={() => onHold?.(true)} onTouchEnd={() => onHold?.(false)}
    onTouchCancel={() => onHold?.(false)} {...(!readOnly && !overflow && !drag.enabled ? pan.panHandlers : {})}>
    {!readOnly && <Pressable accessibilityRole="button" accessibilityLabel={t('student.trainingWeekStrip.previous')}
      accessibilityState={{ disabled: !(previousDayID || onPreviousPlan) }} disabled={!(previousDayID || onPreviousPlan)}
      onPress={() => { if (previousDayID) onSelect(previousDayID); else onPreviousPlan?.(); }} style={[styles.arrow, { paddingLeft: spacing.base }]}
      {...(overflow ? pan.panHandlers : {})}>
      <MaterialCommunityIcons name="chevron-left" size={spacing.lg} color={previousDayID || onPreviousPlan ? colors.textPrimary : colors.textDisabled} />
    </Pressable>}
    <View testID="week-calendar" style={styles.calendar} onLayout={event => {
      setRowWidth(event.nativeEvent.layout.width);
      drag.setHeight(event.nativeEvent.layout.height);
    }}>
      {overflow ? <ScrollView key={week.number} horizontal contentContainerStyle={styles.days}
        scrollEnabled={!drag.locked} onScroll={event => { drag.setOffset(event.nativeEvent.contentOffset.x); }}
        scrollEventThrottle={16} showsHorizontalScrollIndicator>
        {calendar}
      </ScrollView> : <View style={styles.days}>{calendar}</View>}
      {drag.floating && <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0,
        transform: drag.position.getTranslateTransform(), width: 46, height: 46, borderRadius: 23, borderWidth: 2,
        borderColor: colors.gold500, backgroundColor: colors.gold200, elevation: 8, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ ...font.mono(15, 'bold'), color: colors.gold900 }}>{Number(drag.floating.date.slice(-2))}</Text>
      </Animated.View>}
    </View>
    {!readOnly && <Pressable accessibilityRole="button" accessibilityLabel={t('student.trainingWeekStrip.next')}
      accessibilityState={{ disabled: !(nextDayID || onNextPlan) }} disabled={!(nextDayID || onNextPlan)}
      onPress={() => { if (nextDayID) onSelect(nextDayID); else onNextPlan?.(); }} style={[styles.arrow, { paddingRight: spacing.base }]}
      {...(overflow ? pan.panHandlers : {})}>
      <MaterialCommunityIcons name="chevron-right" size={spacing.lg} color={nextDayID || onNextPlan ? colors.textPrimary : colors.textDisabled} />
    </Pressable>}
  </View>;
}

const createStyles = (colors: Colors) => StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'stretch' },
  // The parent bleeds the strip to the screen edges: 16dp of page gutter plus the 28dp arrow column
  // (iOS TrainingWeekArrow) make one 44dp-wide target that lies fully inside its parents.
  arrow: { width: spacing.base + spacing.point28, minHeight: spacing.xxxl, alignItems: 'center', justifyContent: 'center' },
  calendar: { flex: 1, minWidth: 0 },
  days: { flexDirection: 'row', gap: spacing.point2 },
  day: { flex: 1, minWidth: 0, minHeight: spacing.xxxl, paddingHorizontal: spacing.zero, paddingVertical: spacing.xs, gap: spacing.point2, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control, backgroundColor: colors.bgBase },
  statusSlot: { height: spacing.base, alignItems: 'center', justifyContent: 'center' },
  restDay: { backgroundColor: colors.bgBase, borderWidth: 0, paddingVertical: spacing.sm, gap: spacing.xs },
  restLabel: { ...font.body(10), color: colors.textMuted, textAlign: 'center', alignSelf: 'stretch' },
  currentDay: { backgroundColor: colors.goldSoft },
  selectedDay: { borderColor: colors.textPrimary },
  shortDate: { ...font.mono(11), color: colors.textPrimary, textAlign: 'center', alignSelf: 'stretch' },
  behind: { ...font.mono(10), color: colors.goldText },
  date: { ...font.body(11), letterSpacing: 0.7, color: colors.textMuted, textAlign: 'center', alignSelf: 'stretch' },
  currentDate: { color: colors.goldText },
  currentWeekday: { ...font.body(10, 'bold'), color: colors.goldText },
});
