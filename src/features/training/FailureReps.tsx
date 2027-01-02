import { useEffect, useState } from 'react';
import { Animated, Easing, Text, View } from 'react-native';
import { font, useColors } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';
import { t } from '@/i18n';

export function FailurePill({ small = false }: { small?: boolean }) {
  const colors = useColors();
  return <View importantForAccessibility="no-hide-descendants" style={{ flexShrink: 1, height: small ? 15 : 18,
    paddingHorizontal: small ? 5 : 6, borderRadius: 99, justifyContent: 'center', backgroundColor: colors.goldSoft }}>
    <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
      style={{ ...font.body(small ? 10 : 11, 'semibold'), includeFontPadding: false, color: colors.goldText }}>{t('loadTypes.failure')}</Text>
  </View>;
}

export function FailureCaret({ editing = false }: { editing?: boolean }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [phase] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const blink = Animated.loop(Animated.timing(phase, {
      toValue: 1, duration: 1100, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    }));
    blink.start();
    return () => blink.stop();
  }, [phase, reduced]);
  return <Animated.View style={{ width: 2, height: editing ? 20 : 15, borderRadius: 1, backgroundColor: colors.gold500,
    opacity: reduced ? 1 : phase.interpolate({ inputRange: [0, .499, .5, 1], outputRange: [1, 1, 0, 0] }) }} />;
}

export function FailureReps({ value, done, current, narrow }: {
  value: string; done: boolean; current: boolean; narrow: boolean;
}) {
  const colors = useColors();
  return <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: 'center', gap: narrow ? 2 : 3 }}>
    <Text allowFontScaling={false} style={{ ...font.body(12), color: colors.textMuted }}>×</Text>
    {value ? <Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.mono(15, 'semibold'), color: colors.textPrimary, width: 24, textAlign: 'center' }}>{value}</Text>
      : <View style={{ width: 24, height: 28, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center',
        borderColor: done ? colors.textMuted : colors.gold500, opacity: done ? .55 : 1, backgroundColor: colors.surfaceCard,
        outlineColor: colors.goldSoft, outlineWidth: current ? 2 : 0 }}>
        {current && <FailureCaret />}
      </View>}
    <FailurePill />
  </View>;
}
