import { useEffect, useMemo, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { font } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';
import { VideoBadgePalette as palette } from '@/features/video-player/badge-palette';
import { VideoBadgeCard } from '@/features/video-player/VideoBadgeCard';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { t } from '@/i18n';
import type { SpeedResult } from './engine';
import { flashSeconds, liftProgress } from './progress';

const gold = '#FFB800';
type Frame = SpeedResult['frames'][number];
type Rep = SpeedResult['reps'][number];

function paths(points: Frame[], bottom: number, time: number, project: (p: Frame) => string) {
  let down = '', up = '', previous = '';
  for (const point of points) {
    if (point.time > time) continue;
    if (!point.valid) { previous = ''; continue; }
    const xy = project(point);
    if (point.time <= bottom) down += (previous ? 'L' : 'M') + xy;
    else up += (previous ? (up ? 'L' : 'M' + previous + 'L') : 'M') + xy;
    previous = xy;
  }
  return <>
    {down && <Path d={down} stroke="white" strokeWidth={2} strokeLinecap="round" fill="none" />}
    {up && <Path d={up} stroke={gold} strokeWidth={2.5} strokeLinecap="round" fill="none" />}
  </>;
}

function Bar({ rep, done, maximum }: { rep: Rep; done: boolean; maximum: number }) {
  const reduced = useReducedMotion();
  const [height] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(height, { toValue: done ? 42 * rep.meanSpeed / maximum : 0,
      duration: !done || reduced ? 0 : 250, useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [done, height, maximum, reduced, rep.meanSpeed]);
  return <View style={{ flex: 1, gap: 2 }}>
    {done && <Text allowFontScaling={false} adjustsFontSizeToFit numberOfLines={1}
      style={{ color: 'white', textAlign: 'center', ...font.mono(10, 'semibold') }}>{rep.meanSpeed.toFixed(2)}</Text>}
    <Animated.View style={{ height, backgroundColor: gold, borderRadius: 3 }} />
  </View>;
}

export function SpeedGraphics({ aspect, time, result, top, bottom }: {
  aspect: number; time: number; result: SpeedResult; top: number; bottom: number;
}) {
  const [area, setArea] = useState({ width: 0, height: 0 });
  const w = Math.min(area.width, area.height * aspect);
  const h = w / aspect;
  // A finished trace stays for a second, even when the next rep starts sooner.
  const segments = useMemo(() => result.reps.map(rep => ({
    rep, points: result.frames.filter(p => p.time >= rep.start && p.time <= rep.end),
  })), [result.reps, result.frames]);
  const traces = segments.filter(({ rep }) => rep.start <= time && time <= rep.end + 1);
  const current = traces.at(-1);
  const rep = current?.rep;
  const point = current?.points.findLast(p => p.time <= time);
  const live = point?.valid && rep && time >= rep.bottom && time <= rep.top;
  const max = Math.max(.01, ...result.reps.map(r => r.meanSpeed));
  const compact = area.height - top - bottom < 300;
  const chartWidth = Math.min(172, area.width * .43);
  const columns = Math.max(1, Math.floor((chartWidth - 17) / 25));
  const first = Math.max(0, result.reps.filter(r => r.top <= time).length - columns);
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}
    onLayout={e => setArea(e.nativeEvent.layout)}>
    {rep && w > 0 && <View style={{ width: w, height: h }}>
      <Svg width={w} height={h}>
        {traces.map(({ rep: r, points }) => <G key={r.start}>{paths(points, r.bottom, time, p => `${p.x * w} ${p.y * h}`)}</G>)}
      </Svg>
      {live && <Text allowFontScaling={false} style={{ position: 'absolute', color: gold, ...font.mono(18, 'bold'),
        left: Math.max(0, Math.min(w - 104, point.x * w + 14)), top: point.y * h - 24,
        textShadowColor: 'black', textShadowRadius: 5 }}>{Math.max(0, point.velocity).toFixed(2)} {t('vbt.speedUnit')}</Text>}
    </View>}
    {chartWidth > 0 && <View style={{ position: 'absolute', top, right: 12, width: chartWidth, gap: 8,
      transformOrigin: 'top right', transform: [{ scale: compact ? .72 : 1 }] }}>
      <View style={styles.chart}>
        <View style={styles.line}>
          <Text allowFontScaling={false} style={styles.title}>{t('vbt.speed')}</Text>
          <Text allowFontScaling={false} style={{ color: gold, ...font.mono(12, 'semibold') }}>{point?.valid && rep && time <= rep.end ? Math.abs(point.velocity).toFixed(2) : '—'}</Text>
        </View>
        <Svg width={chartWidth - 20} height={44}>
          <Path d={`M0 42H${chartWidth - 20}`} stroke="#FFFFFF66" />
          {current && rep && paths(current.points, rep.bottom, time, p => `${(p.time - rep.start) / (rep.end - rep.start) * (chartWidth - 20)} ${42 - Math.min(40, Math.abs(p.velocity) * 32)}`)}
        </Svg>
      </View>
      <View style={styles.chart}>
        <Text allowFontScaling={false} style={styles.title}>{t('vbt.reps')}</Text>
        <View style={{ height: 62, flexDirection: 'row', alignItems: 'flex-end', gap: 3 }}>
          {result.reps.slice(first, first + columns).map(r => <Bar key={r.start} rep={r} done={time >= r.top} maximum={max} />)}
        </View>
      </View>
    </View>}
  </View>;
}

export function SpeedBadge({ result, time, badge, width }: {
  result: SpeedResult; time: number; badge: VideoBadgeInfo; width: number;
}) {
  // 300 design units including the existing card's 22-unit insets on each side.
  const s = Math.min(width, 276) / 300;
  const completed = result.reps.filter(rep => rep.top <= time);
  const last = completed.at(-1);
  const fill = liftProgress(result.reps, result.frames, time);
  const flash = last && time - last.top < flashSeconds;
  const small = { ...font.body(16 * s, 'medium'), includeFontPadding: false, color: palette.label };
  return <VideoBadgeCard info={badge} form="playback" scale={s} renderDetails={({ exerciseName, weightText, rpeText }) => {
    const load = [weightText && t('vbt.badgeWeight', [weightText]), rpeText && t('vbt.badgeRpe', [rpeText])].filter(Boolean).join(' · ');
    return <View style={{ width: 256 * s }}>
      <View style={[styles.line, { marginTop: 12 * s, columnGap: 8 * s }]}>
        <Text allowFontScaling={false} numberOfLines={1} style={{ ...font.body(21 * s, 'medium'), flex: 1,
          includeFontPadding: false, color: palette.text }}>{exerciseName}</Text>
        {last && <Text allowFontScaling={false} style={small}>{t('vbt.rep', [completed.length])}</Text>}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 34 * s, columnGap: 6 * s }}>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
          style={{ ...small, flex: 1, paddingBottom: 2 * s, fontVariant: ['tabular-nums'] }}>{load}</Text>
        {last && <>
          <Text allowFontScaling={false} style={{ ...font.mono(26 * s, 'bold'), includeFontPadding: false, color: palette.gold }}>
            {last.meanSpeed.toFixed(2)}
          </Text>
          <Text allowFontScaling={false} style={{ ...small, paddingBottom: 2 * s, color: palette.unit }}>{t('vbt.speedUnit')}</Text>
        </>}
      </View>
      <View style={{ width: '100%', marginTop: 14 * s, height: 18 * s, borderRadius: 9 * s,
        backgroundColor: '#FFFFFF33', outlineWidth: flash ? 2 : 0, outlineColor: '#FFDB78', outlineOffset: 2 }}>
        <View style={{ height: '100%', borderRadius: 9 * s, width: `${fill * 100}%`,
          experimental_backgroundImage: 'linear-gradient(to right, #D97706, #FFB800)' }} />
      </View>
    </View>;
  }} />;
}

const styles = StyleSheet.create({
  chart: { backgroundColor: '#0C0C0E90', borderRadius: 16, padding: 10, gap: 4 },
  title: { color: 'white', ...font.body(12, 'semibold') },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
});
