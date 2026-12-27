import { useId, useState } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { useColors } from '@/design';
import { monotonePath, type ChartPosition } from '@/design/e1rm-chart';
import { getLocale } from '@/i18n';
import type { Point } from '../metrics';

// Only thin the drawn path. Hit testing and the marker use the full series.
function lineSamples(points: ChartPosition[]) {
  const segments = 14;
  if (points.length <= segments + 1) return points;
  const first = points[0];
  const span = points[points.length - 1].x - first.x;
  if (span <= 0) return points;
  const buckets = new Map<number, ChartPosition>();
  for (const point of points) {
    const bucket = Math.ceil(((point.x - first.x) * segments) / span);
    buckets.set(bucket, point);
  }
  return [...buckets.values()];
}

export function Curve({
  series,
  today,
  endDate = today,
  mini = false,
  ghost = series.length < 2,
  index,
  select,
}: {
  series: Point[];
  today: string;
  endDate?: string;
  mini?: boolean;
  ghost?: boolean;
  index?: number;
  select?: (index?: number) => void;
}) {
  const c = useColors();
  const id = 'curve' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [width, setWidth] = useState(354);
  const left = mini ? 3 : 18,
    right = width - (mini ? 8 : 18);
  const base = mini ? 86 : 168;
  const height = mini ? (ghost ? 96 : 86) : ghost ? (series.length ? 130 : 150) : 208;
  const low = Math.min(...series.map((p) => p.value)),
    high = Math.max(...series.map((p) => p.value));
  const from = Date.parse(series[0]?.date ?? today);
  const span = Math.max(1, Date.parse(today) - from);
  const x = (d: number) => left + ((d - from) / span) * (right - left);
  const positions = series.map(({ date, value }) => ({
    x: x(Date.parse(date)),
    y: (mini ? 10 : 18) + ((high - value) / (high - low || 1)) * (mini ? 46 : 128),
  }));
  const end = positions.at(-1);
  const stop = x(Date.parse(endDate));
  if (end && end.x < stop) positions.push({ ...end, x: stop });
  const path = ghost
    ? monotonePath(
        [0, 0.25, 0.48, 0.77, 1].map((v, i) => ({
          x: left + v * (right - left),
          y: height * [0.86, 0.72, 0.6, 0.32, 0.15][i],
        })),
      )
    : monotonePath(lineSamples(positions));
  const marker = index === undefined ? positions.at(-1) : positions[index];
  const ticks: { label: string; x: number; atStart: boolean }[] = [];
  if (!mini && !ghost) {
    const d = new Date(today + 'T00:00:00Z');
    d.setUTCDate(1);
    const first = new Date(from);
    const months =
      (d.getUTCFullYear() - first.getUTCFullYear()) * 12 +
      d.getUTCMonth() -
      first.getUTCMonth() +
      (first.getUTCDate() === 1 ? 1 : 0);
    const capacity = Math.max(2, Math.min(6, Math.floor(width / 54)));
    const stride = Math.max(1, Math.ceil(months / capacity));
    // Keep the current month on the grid, then lay labels out from left to right.
    let nextLabelX = left;
    for (let offset = Math.floor((months - 1) / stride) * stride; offset >= 0; offset -= stride) {
      const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - offset, 1));
      const position = Math.min(right - 10, x(month.getTime()));
      if (position < nextLabelX) continue;
      const yearLabel = month.getUTCMonth() === 0;
      const label = month.toLocaleDateString(getLocale(), {
        timeZone: 'UTC',
        ...(yearLabel ? { year: 'numeric' } : { month: 'short' }),
      });
      const atStart = position < left + 12;
      ticks.push({ label, x: position, atStart });
      // An edge-aligned year extends farther right than a centered month.
      nextLabelX = position + (atStart && yearLabel ? 64 : 44);
    }
  }
  function touch(e: GestureResponderEvent) {
    const px = e.nativeEvent.locationX;
    let closest = 0;
    for (let i = 1; i < series.length; i++)
      if (Math.abs(positions[i].x - px) < Math.abs(positions[closest].x - px)) closest = i;
    select?.(closest);
  }
  return (
    <View
      testID={mini ? 'mini-chart' : 'trend-chart'}
      style={{ height }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !!select && !ghost}
      onResponderGrant={touch}
      onResponderMove={touch}
      onResponderRelease={() => select?.()}
      onResponderTerminate={() => select?.()}
      onResponderTerminationRequest={() => false}
    >
      <Svg pointerEvents="none" width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <Stop offset="0" stopColor={c.gold500} stopOpacity={0.32} />
            <Stop offset="1" stopColor={c.gold500} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Path
          d={path + ' V' + (ghost ? height : base) + ' H' + left + ' Z'}
          fill={ghost ? c.bgBase : 'url(#' + id + ')'}
        />
        <Path
          d={path}
          stroke={ghost ? c.borderStrong : c.gold500}
          strokeWidth={ghost ? 2 : 3.2}
          strokeDasharray={ghost ? [4, 6] : undefined}
          strokeLinecap="round"
          fill="none"
        />
        {!ghost && !mini && <Line x1={left} x2={right} y1={base} y2={base} stroke={c.borderDefault} />}
        {ticks.map((tick) => (
          <SvgText
            key={tick.x}
            y={192}
            x={tick.x}
            fontSize={12}
            textAnchor={tick.atStart ? 'start' : 'middle'}
            fill={c.textSecondary}
          >
            {tick.label}
          </SvgText>
        ))}
        {!ghost && marker && (
          <>
            {index !== undefined && (
              <Line x1={marker.x} x2={marker.x} y1={6} y2={base} stroke={c.gold500} strokeOpacity={0.5} />
            )}
            <Circle cx={marker.x} cy={marker.y} r={mini ? 8 : 11} fill={c.goldSoft} />
            <Circle
              cx={marker.x}
              cy={marker.y}
              r={mini ? 5 : 6}
              fill={c.gold500}
              stroke={c.surfaceCard}
              strokeWidth={2.5}
            />
          </>
        )}
        {ghost && series.length > 0 && <Circle cx={left} cy={height * 0.86} r={5} fill={c.gold500} />}
      </Svg>
    </View>
  );
}
