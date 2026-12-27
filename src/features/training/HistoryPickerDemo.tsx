import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { font, useColors } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';
import { t } from '@/i18n';

export function HistoryPickerDemo() {
  const c = useColors();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(progress, { toValue: 1, duration: 4000, easing: v => v, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [progress, reduced]);
  const tween = (inputRange: number[], outputRange: number[], still: number) =>
    reduced ? still : progress.interpolate({ inputRange, outputRange });
  const visible = tween([0, 0.24, 0.42, 0.86, 1], [0, 0, 1, 1, 0], 1);
  const selected = tween([0, 0.36, 0.40, 0.94, 1], [0, 0, 1, 1, 0], 1);
  const caption = { ...font.body(15), textAlign: 'center' as const, color: c.textSecondary, lineHeight: 22, marginTop: 10, marginBottom: 18 };
  const pairs = [['rpeTable.squat', 'historyIntro.press'], [], ['rpeTable.bench', 'historyIntro.pushdown'], [], ['rpeTable.deadlift', 'historyIntro.row']] as const;
  return <>
    <Text accessibilityRole="header" style={{ ...font.body(18, 'bold'), textAlign: 'center', color: c.textPrimary, marginBottom: 16 }}>{t('historyIntro.title')}</Text>
    <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: 3, minHeight: 122,
      backgroundColor: c.bgBase, borderRadius: 16, paddingHorizontal: 8, paddingVertical: 12 }}>
      {pairs.map((moves, i) => <View key={i} style={{ flex: 1 }}>
        <Text allowFontScaling={false} style={{ ...font.body(15, 'semibold'), textAlign: 'center', color: c.textPrimary, lineHeight: 28 }}>{21 + i}</Text>
        {!!moves.length && <>
          <Text allowFontScaling={false} style={{ ...font.body(11, 'semibold'), textAlign: 'center', backgroundColor: c.calendarLabel,
            borderRadius: 6, color: c.calendarInk, marginTop: 3, lineHeight: 20 }}>W4D{1 + i / 2}</Text>
          <Animated.View style={{ opacity: visible, transform: [{ translateY: tween([0, 0.24, 0.42, 0.86, 1], [-8, -8, 0, 0, -8], 0) }] }}>
            {moves.map(key => <Text key={key} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
              style={{ ...font.body(11, 'medium'), color: c.textPrimary, backgroundColor: c.surfaceCard, borderRadius: 5,
                marginTop: 3, lineHeight: 18, textAlign: 'center' }}>{t(key)}</Text>)}
          </Animated.View>
        </>}
      </View>)}
      {[-1, 1].map(sign => <Animated.View key={sign} style={{ position: 'absolute', left: '50%', marginLeft: -12, top: 62,
        width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.surfaceCard, backgroundColor: c.modalShadow,
        opacity: tween([0, 0.12, 0.2, 0.42, 0.52, 1], [0, 0, 1, 1, 0, 0], 0),
        transform: [{ translateX: tween([0, 0.2, 0.42, 1], [10, 10, 42, 42].map(x => x * sign), 0) },
          { translateY: tween([0, 0.2, 0.42, 1], [-8, -8, -38, -38].map(y => y * sign), 0) }] }} />)}
    </View>
    <Text style={caption}>{t('historyIntro.history')}</Text>
    <View importantForAccessibility="no-hide-descendants" style={{ padding: 10, backgroundColor: c.bgBase, borderRadius: 16 }}>
      <View style={{ borderRadius: 10, backgroundColor: c.surfaceCard }}>
        {(['historyIntro.lateral', 'historyIntro.extension'] as const).map((key, i) => <View key={key} style={{ flexDirection: 'row', alignItems: 'center',
          minHeight: 38, paddingLeft: 14, paddingRight: 10, borderBottomWidth: i ? 0 : 1, borderColor: c.borderHairline }}>
          <Text allowFontScaling={false} style={{ flex: 1, ...font.body(14.5, 'semibold'), letterSpacing: 0.4, color: c.textPrimary }}>{t(key)}</Text>
          <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: c.borderStrong }}>
            <Animated.View style={{ alignItems: 'center', justifyContent: 'center', backgroundColor: c.gold500, borderRadius: 11,
              margin: -1, height: 22, opacity: i ? selected : 1 }}>
              <Feather name="check" size={15} color={c.inkOnGold} />
            </Animated.View>
          </View>
        </View>)}
      </View>
      <View style={{ marginTop: 9, borderRadius: 17, height: 34, backgroundColor: c.softGoldButton, borderWidth: 1.3,
        borderColor: c.gold500, alignItems: 'center', justifyContent: 'center' }}>
        {[1, 2].map(n => <Animated.Text key={n} allowFontScaling={false} style={{ position: 'absolute', ...font.body(13.5, 'semibold'),
          color: c.finishInk, opacity: n === 2 ? selected : tween([0, 0.36, 0.40, 0.94, 1], [1, 1, 0, 0, 1], 0) }}>
          {t(n === 1 ? 'student.added.join.one' : 'student.added.join', [n])}
        </Animated.Text>)}
      </View>
    </View>
    <Text style={caption}>{t('historyIntro.picker')}</Text>
  </>;
}
