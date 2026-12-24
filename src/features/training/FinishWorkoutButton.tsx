import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { font, GradientFill, radius, spacing, useColors, useTheme } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import { t } from '@/i18n';
import { fadeWidth, progressEdge, type SetProgress } from './exercise-progress';

function ProgressFill({ done, total, finishing }: SetProgress & { finishing: boolean }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const target = progressEdge(width, done, total);
  const [edge] = useState(() => new Animated.Value(target));
  useEffect(() => {
    if (reduced || !width) { edge.setValue(target); return; }
    const animation = Animated.timing(edge, {
      toValue: target, duration: finishing ? 480 : 400, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [width, edge, target, finishing, reduced]);
  return <View accessible={false} pointerEvents="none"
    style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, overflow: 'hidden' }]}
    onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    {width > 0 && <>
      <GradientFill stops={[{ color: colors.finishStart, offset: 0 }, { color: colors.finishEnd, offset: 1 }]} />
      <Animated.View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: width + fadeWidth,
        flexDirection: 'row', transform: [{ translateX: reduced ? target : edge }] }}>
        <View style={{ width: fadeWidth }}>
          <GradientFill stops={[0, 0.14, 0.5, 0.86, 1].map((opacity, i) => ({ color: colors.finishBase, offset: i / 4, opacity }))} />
        </View>
        <View style={{ flex: 1, backgroundColor: colors.finishBase }} />
      </Animated.View>
    </>}
  </View>;
}

export function FinishWorkoutButton({ label = t('training.finish.title'), progress, disabled = false,
  finishing = false, syncing = false, onComplete }: {
  label?: string; progress?: SetProgress; disabled?: boolean; finishing?: boolean; syncing?: boolean; onComplete: () => void;
}) {
  const { colors, scheme } = useTheme();
  const boxShadow = scheme === 'light' ? [
    { offsetX: 0, offsetY: 1, blurRadius: 2, color: `${colors.ctaFill}1A` },
    { offsetX: 0, offsetY: 6, blurRadius: 14, color: `${colors.ctaFill}33` },
  ] : [{ offsetX: 0, offsetY: 4, blurRadius: 14, color: `${colors.gold500}4D` }];
  const total = progress?.total ?? 0;
  const done = finishing ? total : progress?.done ?? 0;
  const [counterWidth, setCounterWidth] = useState(0);
  const locked = disabled || finishing || syncing;
  return <Pressable testID="finish-workout" accessibilityRole={syncing ? 'progressbar' : 'button'}
    accessibilityLabel={total ? t('training.finish.progress', [label, done, total]) : label}
    accessibilityState={{ disabled: locked, busy: syncing }} disabled={locked} feedback={locked ? 'none' : 'standard'}
    onPress={onComplete} style={{ minHeight: spacing.completionControlHeight, borderRadius: radius.pill, boxShadow,
      backgroundColor: colors.finishBase, justifyContent: 'center', opacity: disabled && !finishing && !syncing ? 0.55 : 1 }}>
    {total > 0 && <ProgressFill done={done} total={total} finishing={finishing} />}
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 6 }}>
      {total > 0 && <View style={{ width: counterWidth }} />}
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 4 }}>
        {syncing ? <ActivityIndicator color={colors.finishInk} /> :
          <MaterialCommunityIcons name="check-circle-outline" size={19} color={colors.finishInk} />}
        <Text style={{ ...font.body(15, 'bold'), flexShrink: 1, textAlign: 'center', color: colors.finishInk }}>{label}</Text>
      </View>
      {total > 0 && <Text onLayout={event => setCounterWidth(event.nativeEvent.layout.width)}
        style={{ ...font.mono(13, 'semibold'), color: colors.finishInk }}>{`${done}/${total}`}</Text>}
    </View>
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.gold500 }]} />
  </Pressable>;
}
