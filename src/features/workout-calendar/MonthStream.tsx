import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Animated, Easing, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useColors } from '@/design/theme';
import { font } from '@/design/tokens';
import { useReducedMotion } from '@/design/useReducedMotion';
import { getLocale, t } from '@/i18n';
import { monthName } from './Controls';
import { WeekRow } from './WeekRow';
import {
  anchoredOffset, gridLayout, openingOffset, pinchMode, rowAt, todayVisible,
  type CalendarDays, type GridLayout, type GridMode,
} from './viewport';

type Props = {
  mode: GridMode; today: string; months: string[]; days: CalendarDays; scale: number;
  destination: { month: string; date?: string };
  report: (month: string, todayVisible: boolean) => void;
  switchMode: (mode: GridMode) => void;
};
type Transition = { from: GridLayout; delta: number; progress: Animated.Value };

function PinchSurface({ begin, update, finish, children }: {
  begin: () => void; update: (event: { scale: number; focalY: number }) => void; finish: () => void; children: ReactElement;
}) {
  const gesture = useMemo(() => Gesture.Pinch().withTestId('calendar-pinch').runOnJS(true)
    .onStart(begin).onUpdate(update).onFinalize(finish), [begin, update, finish]);
  const nativeScroll = useMemo(() => Gesture.Native(), []);
  return <GestureDetector gesture={Gesture.Simultaneous(gesture, nativeScroll)}>{children}</GestureDetector>;
}

export function MonthStream({ mode, today, months, days, scale, destination, report, switchMode }: Props) {
  const c = useColors();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const [size, resize] = useState({ width: window.width, height: window.height });
  const { width, height } = size;
  const layout = useMemo(() => gridLayout(months, days, mode, width, scale), [months, days, mode, width, scale]);
  const scroll = useRef<ScrollView>(null);
  const [center, setCenter] = useState(() => openingOffset(layout, destination.month, destination.date ?? today, height));
  const offset = useRef(center);
  // Where the last jump or zoom is heading. The scroll command reaches Android before the taller
  // content does and stops at the old end. Nothing reports when the content has really grown, so
  // ask again every frame until a scroll event confirms the place.
  const heading = useRef<number | undefined>(undefined);
  const frame = useRef(0);
  const head = useCallback((y: number) => {
    heading.current = y;
    cancelAnimationFrame(frame.current);
    let left = 30;
    const go = () => {
      if (heading.current === undefined) return;
      scroll.current?.scrollTo({ y: heading.current, animated: false });
      if (left-- > 0) frame.current = requestAnimationFrame(go);
      else heading.current = undefined;
    };
    go();
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const previous = useRef({ layout, destination, measured: false, mode });
  const [measured, setMeasured] = useState(false);
  const focal = useRef<number | undefined>(undefined);
  const [transition, animate] = useState<Transition>();
  const [pinching, setPinching] = useState(false);
  const ratio = useRef(1);
  const beginPinch = useCallback(() => {
    ratio.current = 1;
    setPinching(true);
  }, []);
  const zoomAt = useCallback(({ scale, focalY }: { scale: number; focalY: number }) => {
    const next = pinchMode(mode, scale / ratio.current);
    if (next === mode) return;
    focal.current = focalY;
    ratio.current = scale;
    switchMode(next);
  }, [mode, switchMode]);
  const finishPinch = useCallback(() => setPinching(false), []);

  const tail = Math.max(70, height - layout.rows.at(-1)!.height);

  // Keep the scroll extent stable during a zoom. Interpolate only the mounted
  // rows, in the new scroll coordinates, so the touched row never translates.
  useLayoutEffect(() => {
    const last = previous.current;
    const zoom = last.mode !== mode;
    const jump = last.destination !== destination || last.measured !== measured;
    const target = Math.min(layout.height + tail - height, jump ? openingOffset(layout, destination.month, destination.date ?? today, height)
      : anchoredOffset(last.layout, layout, offset.current, focal.current ?? height / 2));
    focal.current = undefined;
    previous.current = { layout, destination, measured, mode };
    if (zoom && !jump && !reduced && last.layout.rows.length === layout.rows.length) {
      const progress = new Animated.Value(0);
      animate({ from: last.layout, delta: target - offset.current, progress });
      Animated.timing(progress, { toValue: 1, duration: 280, easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: false }).start(() => animate(current => current?.progress === progress ? undefined : current));
    } else animate(undefined);
    offset.current = target;
    setCenter(target);
    head(target);
    report(layout.rows[rowAt(layout, target + height * 0.3)].month, todayVisible(layout, today, target, height));
  }, [destination, head, height, layout, measured, mode, reduced, report, tail, today]);

  // A bounded window of weeks, not whole months. Even a very tall week can be
  // reached directly by its absolute position without rendering its predecessors.
  const first = rowAt(layout, center - height);
  const last = rowAt(layout, center + height * 2);
  return <View style={{ flex: 1, backgroundColor: c.surfaceCard }} onLayout={e => {
      const { width, height } = e.nativeEvent.layout;
      if (width && height) {
        setMeasured(true);
        if (width !== size.width || height !== size.height) resize({ width, height });
      }
    }}>
    <PinchSurface begin={beginPinch} update={zoomAt} finish={finishPinch}>
      <ScrollView ref={scroll} scrollEnabled={!pinching} scrollEventThrottle={16} showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => { heading.current = undefined; }}
        onScroll={event => {
          const y = event.nativeEvent.contentOffset.y;
          if (heading.current !== undefined && Math.abs(y - heading.current) > 1) return;
          heading.current = undefined;
          offset.current = y;
          if (Math.abs(y - center) > height / 3) setCenter(y);
          report(layout.rows[rowAt(layout, y + height * 0.3)].month, todayVisible(layout, today, y, height));
        }}>
        <View style={{ height: layout.height + tail }}>
          {layout.rows.slice(first, last + 1).map((row, index) => {
            const old = transition?.from.rows[first + index];
            const interpolate = (from: number, to: number) => transition?.progress.interpolate({
              inputRange: [0, 1], outputRange: [from, to],
            }) ?? to;
            const year = !row.week && (row.month === months[0] || row.month.endsWith('-01')) ? t('history.yearLabel', [row.month.slice(0, 4)]) : '';
            const name = row.week ? '' : monthName(row.month);
            return <Animated.View key={first + index} style={{ position: 'absolute', left: 0, right: 0, overflow: 'hidden',
              top: old && transition ? interpolate(old.top + transition.delta, row.top) : row.top,
              height: old ? interpolate(old.height, row.height) : row.height }}>
              {row.week ? <WeekRow week={row.week} mode={mode} days={days} today={today} width={width} scale={scale} />
                : <Text maxFontSizeMultiplier={1.3} style={{ ...font.body(21, 'bold'), color: c.textPrimary, paddingLeft: 16, paddingTop: 14 }}>
                  {getLocale() === 'en' ? [name, year].join(' ').trim() : year + name}
                </Text>}
            </Animated.View>;
          })}
        </View>
      </ScrollView>
    </PinchSurface>
  </View>;
}
