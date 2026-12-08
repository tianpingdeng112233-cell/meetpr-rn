import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';

import type { MeetSummary } from '@/api/domains/meet-results';
import { Card, font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { meetTrend, type TrendView } from './meet-trend';
import { Copy, row } from './ui';

const viewLabel = (view: TrendView) => t(view === 'total' ? 'meet.trendTotal' : 'meet.gl');
const plotHeight = 150;
const sidePadding = 34;

function TrendPlot({ trend, onOpen }: { trend: ReturnType<typeof meetTrend>; onOpen: (id: string) => void }) {
  const colors = useColors();
  const [viewport, setViewport] = useState(350);
  const scroller = useRef<ScrollView>(null);
  const scrollToLatest = () => scroller.current?.scrollToEnd({ animated: false });
  const { points, bestId, scrollable, view } = trend;
  const span = viewport - 2 * sidePadding;
  const step = scrollable ? 72 : span / (points.length - 1);
  const width = scrollable ? 2 * sidePadding + step * (points.length - 1) : viewport;
  const values = points.map(point => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const positions = points.map((point, index) => ({
    ...point,
    x: sidePadding + index * step,
    y: max === min ? 112 : 112 - (point.value - min) / (max - min) * 82,
    label: view === 'gl' ? point.value.toFixed(2) : String(point.value),
  }));
  const line = positions.map(({ x, y }, index) => (index === 0 ? 'M' : 'L') + x + ' ' + y).join(' ');
  const area = line + ' V126 H' + sidePadding + ' Z';
  const plot = <View style={{ width, height: plotHeight }}>
    <Svg width={width} height={plotHeight} importantForAccessibility="no-hide-descendants">
      <Defs><LinearGradient id="meetArea" x1="0%" x2="0%" y1="0%" y2="100%">
        <Stop offset={0} stopColor={colors.gold500} stopOpacity={0.16} />
        <Stop offset={1} stopColor={colors.gold500} stopOpacity={0} />
      </LinearGradient></Defs>
      <Path d={area} fill="url(#meetArea)" />
      <Path d={line} fill="none" stroke={colors.chartLine} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {positions.map(({ id, date, x, y, label }) => {
        const best = id === bestId;
        return <G key={id}>
          <Circle cx={x} cy={y} r={best ? 6 : 4.5} fill={best ? colors.gold500 : colors.surfaceCard}
            stroke={best ? colors.surfaceCard : colors.chartLine} strokeWidth={2} />
          <SvgText x={x} y={y - 12} textAnchor="middle" fontSize={best ? 13 : 11}
            fontFamily={font.mono(11, best ? 'bold' : 'semibold').fontFamily}
            fill={best ? colors.goldText : colors.textSecondary}>{label}</SvgText>
          <SvgText x={x} y={140} textAnchor="middle" fontSize={10.5} fontFamily={font.mono(10.5).fontFamily}
            fill={colors.textMuted}>{date.slice(2, 7).replace('-', '.')}</SvgText>
        </G>;
      })}
    </Svg>
    {positions.map(({ id, name, date, x, y, label }) => <Pressable key={id} feedback="none" accessibilityRole="button"
      accessibilityLabel={[name, date, viewLabel(view) + ' ' + label + (view === 'total' ? ' kg' : '')].join(', ')}
      onPress={() => onOpen(id)} style={{ position: 'absolute', left: x - 22, top: y - 22, width: 44, height: 44 }} />)}
  </View>;

  return <View style={scrollable && { width: '100%', maxWidth: width - step, alignSelf: 'center' }}
    onLayout={event => setViewport(event.nativeEvent.layout.width)}>
    {scrollable ? <>
      <ScrollView horizontal ref={scroller} showsHorizontalScrollIndicator={false}
        onLayout={scrollToLatest} onContentSizeChange={scrollToLatest}>{plot}</ScrollView>
      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: 0 }}>
        <Svg width={28} height={plotHeight}>
          <Defs><LinearGradient id="meetFade" x1="0%" x2="100%" y1="0%" y2="0%">
            <Stop offset={0} stopColor={colors.surfaceCard} /><Stop offset={1} stopColor={colors.surfaceCard} stopOpacity={0} />
          </LinearGradient></Defs>
          <Rect width={28} height={plotHeight} fill="url(#meetFade)" />
        </Svg>
      </View>
    </> : plot}
  </View>;
}

export function MeetTrendCard({ meets, onOpen }: { meets: readonly MeetSummary[]; onOpen: (id: string) => void }) {
  const colors = useColors();
  const [view, setView] = useState<TrendView>('total');
  useFocusEffect(useCallback(() => { setView('total'); }, []));
  const trend = meetTrend(meets, view);
  if (!trend.visible) return null;
  return <Card style={{ borderRadius: 20, paddingHorizontal: 0, paddingTop: 16, paddingBottom: 12, gap: 6 }}>
    <View style={[row, { paddingHorizontal: 16 }]}>
      <Copy bold style={{ flex: 1 }}>{t('meet.trend')}</Copy>
      {trend.showSegments && <View style={{ flexDirection: 'row', padding: 3, borderRadius: 20, backgroundColor: colors.surfaceKey }}>
        {(['total', 'gl'] as const).map(option => {
          const selected = trend.view === option;
          return <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setView(option)}
            style={{ paddingVertical: 5, paddingHorizontal: 12, borderRadius: 20, backgroundColor: selected ? colors.ctaBackground : 'transparent' }}>
            <Copy size={13} bold style={{ color: selected ? colors.ctaText : colors.textMuted }}>{viewLabel(option)}</Copy>
          </Pressable>;
        })}
      </View>}
    </View>
    <TrendPlot key={trend.view} trend={trend} onOpen={onOpen} />
  </Card>;
}
