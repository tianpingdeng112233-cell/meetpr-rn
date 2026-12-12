import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { palette, useTheme } from '@/design';

export function GlobalAuthBackground() {
  const { colors, scheme } = useTheme();
  const dark = scheme === 'dark';
  const gold = palette.gold500.light;
  const gradientId = useId();
  const fadeId = useId();
  return <View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, { backgroundColor: colors.bgBase }]}>
    <Svg width="100%" height="100%" accessible={false}>
      <Defs>
        <LinearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset={0} stopColor={gold} stopOpacity={dark ? 0.32 : 0.20} />
          <Stop offset={0.45} stopColor={gold} stopOpacity={dark ? 0.14 : 0.09} />
          <Stop offset={1} stopColor={gold} stopOpacity={0} />
        </LinearGradient>
        {/* The approved screen fades the warm overlay back to the page surface. */}
        <LinearGradient id={fadeId} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset={0.18} stopColor={colors.bgBase} stopOpacity={0} />
          <Stop offset={0.68} stopColor={colors.bgBase} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
      <Rect width="100%" height="100%" fill={`url(#${fadeId})`} />
    </Svg>
  </View>;
}
