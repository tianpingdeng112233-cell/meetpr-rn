import { useEffect, useRef, useState } from 'react';
import { Animated, Vibration, type GestureResponderEvent } from 'react-native';
import type { TrainingCalendarCell, TrainingWeek } from '@/domain/plan/week-strip';

type Touch = {
  index: number; startX: number; startY: number; localX: number; localY: number;
  movable: boolean; lifted: boolean; moved: boolean;
};

export function useWeekDrag(week: TrainingWeek | null, width: number, step: number,
  onSelect: (id: string) => void, swipe: (dx: number, dy: number) => void, onMove?: (day: string, date: string) => void, onLock?: (locked: boolean) => void) {
  const enabled = !!(onMove && week?.destinations.length && week.cells.some(cell => cell.status !== 'done'));
  const [shake] = useState(() => new Animated.Value(0));
  const [shaking, setShaking] = useState<number>();
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wobble = (index: number) => {
    setShaking(index);
    Animated.sequence([-4, 4, 0].map(toValue => Animated.timing(shake, {
      toValue, duration: 90, useNativeDriver: true,
    }))).start(() => setShaking(undefined));
  };
  const gesture = useRef<Touch | null>(null);
  const scroll = useRef(0);
  const height = useRef(70);
  const [position] = useState(() => new Animated.ValueXY());
  const [locked, setLocked] = useState(false);
  const [floating, setFloating] = useState<TrainingCalendarCell>();
  const [over, setOver] = useState<string>();

  function lock(value: boolean) {
    setLocked(value);
    onLock?.(value);
  }

  useEffect(() => () => {
    clearTimeout(holdTimer.current);
    if (gesture.current?.movable) onLock?.(false);
    gesture.current = null;
  }, [onLock, week?.number]);

  function track(touch: Touch, event: GestureResponderEvent) {
    const dx = event.nativeEvent.pageX - touch.startX;
    const dy = event.nativeEvent.pageY - touch.startY;
    if (Math.hypot(dx, dy) > 6) touch.moved = true;
    if (touch.moved) clearTimeout(holdTimer.current);
    const cell = week?.calendarCells[touch.index];
    if (!touch.movable || !touch.moved || !cell) return;
    if (!touch.lifted) {
      touch.lifted = true;
      Vibration.vibrate(15);
      setFloating(cell);
    }
    const x = touch.index * step + touch.localX + dx;
    const y = touch.localY + dy;
    const left = x - scroll.current;
    position.setValue({ x: left - 23, y: Math.max(-26, Math.min(20, y - 68)) });
    const target = week.calendarCells[Math.floor((x + 1) / step)];
    const date = left >= 0 && left < width && y > -70 && y < height.current + 70 &&
      target && week.destinations.includes(target.date) ? target.date : undefined;
    setOver(date);
    return date;
  }

  function finish(event?: GestureResponderEvent) {
    const touch = gesture.current;
    if (!touch) return;
    gesture.current = null;
    clearTimeout(holdTimer.current);
    if (touch.movable) lock(false);
    else if (event) swipe(event.nativeEvent.pageX - touch.startX, event.nativeEvent.pageY - touch.startY);
    const date = event && track(touch, event);
    setOver(undefined);
    const source = week?.calendarCells[touch.index];
    if (event && source?.kind === 'training' && !touch.moved) onSelect(source.day.id);
    if (source?.kind !== 'training' || !touch.lifted) return;
    if (date && onMove) {
      setFloating(undefined);
      onMove(source.day.id, date);
    } else {
      Animated.timing(position, { toValue: { x: (touch.index + 0.5) * step - 24 - scroll.current,
        y: height.current / 2 - 13 }, duration: 180, useNativeDriver: true })
        .start(({ finished }) => { if (finished) setFloating(undefined); });
    }
  }

  function handlers(index: number, cell: TrainingCalendarCell) {
    const movable = cell.kind === 'training' && cell.status !== 'done';
    return {
      testID: 'week-cell-' + cell.date,
      onStartShouldSetResponder: () => true,
      onResponderGrant: ({ nativeEvent: e }: GestureResponderEvent) => {
        position.stopAnimation();
        setFloating(undefined);
        gesture.current = { index, startX: e.pageX, startY: e.pageY, localX: e.locationX, localY: e.locationY,
          movable, lifted: false, moved: false };
        if (movable) lock(true);
        else if (cell.kind === 'training') holdTimer.current = setTimeout(() => {
          if (gesture.current) gesture.current.moved = true;
          wobble(index);
        }, 220);
        return movable;
      },
      onResponderMove: (event: GestureResponderEvent) => { if (gesture.current) track(gesture.current, event); },
      onResponderTerminationRequest: () => !movable,
      onResponderTerminate: () => finish(),
      onResponderRelease: finish,
    };
  }
  const setHeight = (value: number) => { height.current = value; };
  const setOffset = (value: number) => { scroll.current = value; };
  return { enabled, shake, shaking, wobble, handlers, locked, floating, position, over, setHeight, setOffset };
}
