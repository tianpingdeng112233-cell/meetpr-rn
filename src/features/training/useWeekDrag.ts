import { useEffect, useRef, useState } from 'react';
import { Animated, Vibration, type GestureResponderEvent } from 'react-native';
import { coachFeedback } from '@/navigation/student-feedback';
import { t } from '@/i18n';
import { mondayOf, offsetDate, type TrainingCalendarCell, type TrainingDateTargets } from '@/domain/plan/week-strip';

type Side = -1 | 1;
type Touch = {
  index: number; startX: number; startY: number; localX: number; localY: number; rowTop: number;
  source: TrainingCalendarCell; targets?: TrainingDateTargets; page: string;
  blocked?: boolean; unlock?: () => void;
  liftedAt?: number; moved: boolean; side?: Side; turned?: Side;
};
export const TURN_MS = 450;
export const ARROW_WIDTH = 44;
const EDGE = 40;

function pageContains(dates: Iterable<string>, monday: string) {
  const end = offsetDate(monday, 7);
  for (const date of dates) if (date >= monday && date < end) return true;
  return false;
}

function canTurn(touch: Touch, side: Side) {
  const page = offsetDate(touch.page, side * 7);
  return page === mondayOf(touch.source.date) || !!touch.targets && pageContains(touch.targets.moves.keys(), page);
}

export function useWeekDrag(width: number, step: number, onSelect: (id: string) => void,
  swipe: (dx: number, dy: number) => void, onMove?: (day: string, date: string) => void, onLock?: (locked: boolean) => void) {
  const [shake] = useState(() => new Animated.Value(0));
  const [shaking, setShaking] = useState<number>();
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const turnTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wobble = (index: number) => {
    setShaking(index);
    Animated.sequence([-4, 4, 0].map(toValue => Animated.timing(shake, {
      toValue, duration: 90, useNativeDriver: true,
    }))).start(() => setShaking(undefined));
  };
  const gesture = useRef<Touch | null>(null);
  const [position] = useState(() => new Animated.ValueXY());
  const [floating, setFloating] = useState<TrainingCalendarCell>();
  const [drag, setDrag] = useState<Touch>();
  const [over, setOver] = useState<string>();

  useEffect(() => () => {
    clearTimeout(holdTimer.current);
    clearTimeout(turnTimer.current);
    gesture.current?.unlock?.();
    gesture.current = null;
  }, []);

  function arm(touch: Touch, side?: Side) {
    if (touch.turned !== side) touch.turned = undefined;
    if (touch.side === side) return;
    clearTimeout(turnTimer.current);
    touch.side = side;
    setDrag({ ...touch });
    if (!side || touch.turned || !canTurn(touch, side)) return;
    turnTimer.current = setTimeout(() => {
      touch.page = offsetDate(touch.page, side * 7);
      touch.turned = side;
      setDrag({ ...touch });
      Vibration.vibrate(10);
    }, TURN_MS);
  }

  function track(touch: Touch, event: GestureResponderEvent) {
    const dx = event.nativeEvent.pageX - touch.startX;
    const dy = event.nativeEvent.pageY - touch.startY;
    if (Math.hypot(dx, dy) > 6) touch.moved = true;
    if (touch.moved) clearTimeout(holdTimer.current);
    if (!touch.targets || !touch.moved) return;
    if (touch.liftedAt === undefined) {
      touch.liftedAt = event.nativeEvent.timestamp;
      Vibration.vibrate(15);
      setFloating(touch.source);
      setDrag({ ...touch });
    }
    const stripWidth = width + ARROW_WIDTH * 2;
    const x = ARROW_WIDTH + touch.index * step + touch.localX + dx;
    const y = touch.rowTop + touch.localY + dy;
    const side = x < EDGE ? -1 : x >= stripWidth - EDGE ? 1 : undefined;
    const center = Math.max(EDGE / 2, Math.min(stripWidth - EDGE / 2, x));
    position.setValue({ x: center - ARROW_WIDTH - 23, y: Math.max(-26, Math.min(20, y - 68)) });
    arm(touch, side);
    const index = Math.floor((x - EDGE) * 7 / (stripWidth - 2 * EDGE));
    const target = !side ? offsetDate(touch.page, index) : undefined;
    const date = target && touch.targets.moves.has(target) ? target : undefined;
    touch.blocked = target ? touch.targets.blockedByNextPlan.has(target)
      : side === 1 && !touch.turned && !canTurn(touch, side) &&
        pageContains(touch.targets.blockedByNextPlan, offsetDate(touch.page, 7));
    setOver(date);
    return date;
  }

  function finish(event?: GestureResponderEvent) {
    const touch = gesture.current;
    if (!touch) return;
    gesture.current = null;
    const date = event && track(touch, event);
    clearTimeout(holdTimer.current);
    clearTimeout(turnTimer.current);
    if (touch.targets) touch.unlock?.();
    else if (event) swipe(event.nativeEvent.pageX - touch.startX, event.nativeEvent.pageY - touch.startY);
    setOver(undefined);
    setDrag(undefined);
    const { source } = touch;
    if (event && source.kind === 'training' && !touch.moved) onSelect(source.day.id);
    if (source.kind !== 'training' || touch.liftedAt === undefined) return;
    const quickVertical = event && event.nativeEvent.timestamp - touch.liftedAt < 300 &&
      Math.abs(event.nativeEvent.pageY - touch.startY) > Math.abs(event.nativeEvent.pageX - touch.startX);
    if (!quickVertical && date && onMove) {
      setFloating(undefined);
      onMove(source.day.id, date);
    } else {
      if (event && !quickVertical && touch.blocked) coachFeedback.toast(t('weekDates.nextPlan'), 'notice');
      Animated.timing(position, { toValue: { x: (touch.index + 0.5) * step - 24,
        y: touch.rowTop ? touch.rowTop : 20 }, duration: 180, useNativeDriver: true })
        .start(({ finished }) => { if (finished) setFloating(undefined); });
    }
  }

  function handlers(index: number, cell: TrainingCalendarCell, targets?: TrainingDateTargets, rowTop = 0) {
    return {
      testID: 'week-cell-' + cell.date + (rowTop ? '-' + rowTop : ''),
      onStartShouldSetResponder: () => true,
      onResponderGrant: ({ nativeEvent: e }: GestureResponderEvent) => {
        position.stopAnimation();
        setFloating(undefined);
        gesture.current = { index, rowTop, startX: e.pageX, startY: e.pageY, localX: e.locationX, localY: e.locationY,
          source: cell, targets, page: mondayOf(cell.date), moved: false };
        if (targets) {
          gesture.current.unlock = () => onLock?.(false);
          onLock?.(true);
        } else if (cell.kind === 'training') holdTimer.current = setTimeout(() => {
          if (gesture.current) gesture.current.moved = true;
          wobble(index);
        }, 220);
        return !!targets;
      },
      onResponderMove: (event: GestureResponderEvent) => { if (gesture.current) track(gesture.current, event); },
      onResponderTerminationRequest: () => !gesture.current?.targets,
      onResponderTerminate: () => finish(),
      onResponderRelease: finish,
    };
  }
  return {
    shake, shaking, handlers, active: drag, floating, position, over,
    hot: (side: Side) => !!drag && canTurn(drag, side),
    charging: (side: Side) => drag?.side === side && !drag.turned && canTurn(drag, side),
  };
}
