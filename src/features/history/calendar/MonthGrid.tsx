import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { useColors } from '@/design';
import { wrapSummaryLoad } from '@/features/training/exercise-summary';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { getLocale, t } from '@/i18n';
import compactNames from '@/i18n/catalog/calendar-exercises.json';
import { dateName, Label, Marker, styles, weekdayName } from './CalendarControls';
import type { CalendarModel, CalendarDay, CalendarExercise } from './calendar-model';
import { centerDate, dateAt, geometry, moveCamera, type Camera, type Pointer, type Size } from './viewport';

type Open = (date: string, exercise?: string, sessionId?: string) => void;
type Props = { camera: Camera; setCamera: (camera: Camera) => void; model: CalendarModel; today: string; open: Open };
const aliases: Record<string, string> = compactNames;

function shortName(name: string, width: number) {
  if (width >= 220) return name;
  if (getLocale() === 'en') {
    const words = name.split(/\s+/);
    return words.length < 2 ? name : words.map(word => word[0]).join('').toUpperCase();
  }
  const short = aliases[name] ?? name;
  return short.length > 4 ? short.slice(0, 2) + short.slice(-2) : short;
}

function ExercisePill({ exercise, width, height, compact, current, onPress }: {
  exercise: CalendarExercise; compact: boolean; width: number; height: number; current: boolean; onPress: () => void;
}) {
  const colors = useColors();
  const full = width >= 220;
  const font = full ? Math.min(17, width / 18) : compact ? Math.min(12, width / 5) : 11;
  const summary = exercise.summary;
  const lines = Math.max(1, Math.min(summary.length, Math.floor(height / (font + 2))));
  const size = Math.min(font, (height - 4) / lines);
  const reps = summary.map(row => row.reps).join(summary.length <= lines ? '\n' : ' / ');
  const kg = summary.map(row => row.weight).join(summary.length <= lines ? '\n' : ' / ');
  return <Pressable accessibilityRole="button" testID={'calendar-exercise-' + exercise.id} onPress={onPress}
    accessibilityLabel={[exercise.name, !compact && reps, !compact && kg].filter(Boolean).join(' ')}
    style={[styles.row, { height, backgroundColor: current && !compact ? colors.borderStrong : colors.surfaceRaised,
      paddingHorizontal: compact ? 1 : full ? Math.min(17, width / 19) : 5, borderRadius: height / 2 }]}>
    <Label strong size={font} style={[styles.fill, compact && styles.middle]} lines={full && height >= 44 ? 2 : 1}>
      {shortName(exercise.name, width)}
    </Label>
    {!compact && <>
      <Label size={size} lines={lines} style={[styles.middle, { width: '23%', color: colors.textSecondary, fontWeight: '500' }]}>{reps}</Label>
      <Label strong size={size} lines={lines} style={[styles.end, { width: '21%' }]}>{wrapSummaryLoad(kg)}</Label>
    </>}
  </Pressable>;
}

const DayCell = memo(function DayCell({ day, date, width, height, compact, faded, today, open }: {
  day?: CalendarDay; date: string; compact: boolean; width: number; height: number; faded: boolean; today: boolean; open: Open;
}) {
  const colors = useColors();
  const full = width >= 220;
  const session = day?.sessions[0];
  const moved = day?.moved ?? [];
  const titleHeight = compact ? Math.max(15, Math.min(21, height * 0.15)) : full ? Math.min(52, height * 0.12) : 25;
  const gap = compact ? 2 : full ? Math.min(11, height * 0.023) : 4;
  const extraDays = (day?.sessions.length ?? 0) - 1;
  const movedHeight = moved.length ? compact ? 15 : full ? 36 : 24 : 0;
  const exercises = session?.exercises ?? [];
  const count = Math.min(exercises.length, 8);
  const pillHeight = Math.max(8, (height - titleHeight - movedHeight - 3) / Math.max(6, count) - gap);
  const current = session?.status === 'active' && exercises.find(item => item.sets.some(row => row.status === 'pending'));
  const title = <View style={[styles.row, styles.center, { height: titleHeight, gap: full ? 9 : compact ? 2 : 4 }]}>
    {session && <Marker status={session.status} size={full ? 16 : compact ? 10 : 12} />}
    <Label size={full ? 19 : compact ? 12 : 14} strong style={today ? { textDecorationLine: 'underline' } : undefined}>
      {compact ? Number(date.slice(8)) : dateName(date)}
    </Label>
    {full && session?.code && <Label muted size={13}>{session.code}</Label>}
    {extraDays > 0 && <Label muted size={11}>+{extraDays}</Label>}
  </View>;
  return <View style={{ width, height, opacity: faded ? 0.4 : 1, overflow: 'hidden',
    borderColor: colors.borderStrong, borderRightWidth: 0.65, borderBottomWidth: 0.65, paddingHorizontal: compact ? 2 : full ? 9 : 3 }}>
    {session || moved.length ? <Pressable testID={'calendar-date-' + date} accessibilityRole="button" onPress={() => open(date)}
      accessibilityLabel={dateName(date)}>{title}</Pressable> : title}
    {moved.length > 0 && <Pressable testID={'calendar-moved-' + date} accessibilityRole="button" style={[styles.center, { height: movedHeight }]}
      accessibilityLabel={t('student.calendar.moved', [dateName(moved[0].date)])}
      onPress={() => open(date, undefined, moved[0].id)}>
      <Label muted size={compact ? 10 : 13}>{compact ? '↗ ' + moved[0].date.slice(5).replace('-', '/') :
        t('student.calendar.moved', [dateName(moved[0].date)])}{moved.length > 1 ? ' +' + (moved.length - 1) : ''}</Label>
    </Pressable>}
    {!session && !moved.length && <Label muted size={compact ? 11 : 14} style={styles.middle}>{t('student.calendar.rest')}</Label>}
    <View style={{ gap }}>
      {exercises.slice(0, count).map((exercise, i) => i === count - 1 && count < exercises.length
        ? <Pressable key="more" style={[styles.center, { height: pillHeight }]} onPress={() => open(date)}>
          <Label muted size={12}>{t('student.calendar.more', [exercises.length - i])}</Label>
        </Pressable>
        : <ExercisePill key={exercise.id} exercise={exercise} width={width} compact={compact} height={pillHeight}
          current={current === exercise} onPress={() => open(date, exercise.id, session?.id)} />)}
    </View>
  </View>;
});

function pointers(event: GestureResponderEvent, offset: { x: number; y: number }): Pointer | null {
  const [a, b] = event.nativeEvent.touches;
  if (!a) return null;
  return {
    x: (b ? (a.pageX + b.pageX) / 2 : a.pageX) - offset.x,
    y: (b ? (a.pageY + b.pageY) / 2 : a.pageY) - offset.y,
    gap: b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0,
  };
}

export function MonthGrid({ camera, model, today, setCamera, open }: Props) {
  const colors = useColors();
  const window = useWindowDimensions();
  const [size, setSize] = useState<Size>({ width: window.width, height: Math.max(500, window.height - 150) });
  const frame = useRef<View>(null);
  const offset = useRef({ x: 0, y: 0 });
  const live = useRef(camera);
  const gestureStart = useRef<{ camera: Camera; pointer: Pointer } | null>(null);
  useLayoutEffect(() => { live.current = camera; }, [camera]);
  const responder = useMemo(() => {
    // PanResponder only registers the callbacks. Native touch events read and update these refs.
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: event => event.nativeEvent.touches.length >= 2,
      onMoveShouldSetPanResponderCapture: (_, gesture) => gesture.numberActiveTouches >= 2 || Math.hypot(gesture.dx, gesture.dy) > 5,
      onPanResponderGrant: event => {
        const pointer = pointers(event, offset.current);
        gestureStart.current = pointer && { pointer, camera: live.current };
      },
      onPanResponderMove: event => {
        const now = pointers(event, offset.current);
        if (!now) return;
        const start = gestureStart.current;
        if (!start || Boolean(now.gap) !== Boolean(start.pointer.gap)) {
          gestureStart.current = { pointer: now, camera: live.current };
          return;
        }
        setCamera(moveCamera(start.camera, size, start.pointer, now));
      },
      onPanResponderTerminationRequest: () => false,
    });
  }, [setCamera, size]);
  const { width, height, top, left, header, compact, body } = geometry(camera, size);
  const firstWeek = Math.floor(-top / height);
  const firstColumn = Math.max(0, Math.floor(-left / width));
  const columns = Array.from({ length: Math.min(7, Math.ceil((size.width - left) / width)) - firstColumn }, (_, i) => firstColumn + i);
  const rows = Array.from({ length: Math.ceil((body - top) / height) - firstWeek }, (_, i) => firstWeek + i);
  const visible = centerDate(camera);
  return <View style={{ flex: 1, overflow: 'hidden' }} {...responder.panHandlers} ref={frame} collapsable={false}
    onLayout={event => {
      const { width: available, height: space } = event.nativeEvent.layout;
      if (available && space) setSize({ width: available, height: space });
      frame.current?.measureInWindow((x, y) => { offset.current = { x, y }; });
    }}>
    <View style={[styles.row, { height: header, marginLeft: left + firstColumn * width, width: width * columns.length }]}>
      {columns.map(column => <View key={column} style={[styles.center, { width, height: header, borderRightWidth: 0.65,
        borderBottomWidth: 0.65, borderColor: colors.borderStrong, opacity: width > size.width * 0.65 && Math.abs(column + 0.5 - camera.column) > 0.8 ? 0.4 : 1 }]}>
        <Label strong size={compact ? 13 : 15}>{weekdayName(column)}</Label>
        {!compact && <View style={[styles.row, { width: '100%', paddingHorizontal: width >= 220 ? Math.min(17, width / 19) + 9 : 8, marginTop: 5 }]}>
          <Label muted size={width >= 220 ? 13 : 10} style={styles.fill}>{t('student.calendar.exercise')}</Label>
          <Label muted size={width >= 220 ? 13 : 10} style={[styles.middle, { width: '23%' }]}>{t('student.calendar.reps')}</Label>
          <Label muted size={width >= 220 ? 13 : 10} style={[styles.end, { width: '21%' }]}>{width >= 220 ? t('student.calendar.kg') : 'kg'}</Label>
        </View>}
      </View>)}
    </View>
    <View style={{ flex: 1, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', left: left + firstColumn * width, top: top + firstWeek * height }}>
        {rows.map(week => <View key={week} style={styles.row}>
          {columns.map(column => {
            const date = dateAt(week, column);
            const faded = width >= size.width * 0.7 ? date !== visible : date.slice(0, 7) !== visible.slice(0, 7);
            return <DayCell key={date} day={model.days.get(date)} date={date} compact={compact} width={width} height={height}
              today={date === today} faded={faded} open={open} />;
          })}
        </View>)}
      </View>
    </View>
  </View>;
}
