import { useEffect, useState } from 'react';
import { Animated, Easing, Text, View, type TextProps } from 'react-native';
import { font, useColors } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';

export function useTimeline(active: boolean, duration: number) {
  const reduced = useReducedMotion();
  const [p] = useState(() => new Animated.Value(0.66));
  useEffect(() => {
    if (reduced || !active) {
      p.setValue(0.66);
      return;
    }
    p.setValue(0);
    const loop = Animated.loop(Animated.timing(p, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [active, duration, p, reduced]);
  return p;
}

// Bake the prototype's cosine ease into native interpolation nodes once per transition.
export function tween(p: Animated.Value, start: number, end: number, from = 0, to = 1) {
  const samples = Array.from({ length: 11 }, (_, i) => i / 10);
  return p.interpolate({
    inputRange: samples.map((x) => start + x * (end - start)),
    outputRange: samples.map((x) => from + ((to - from) * (1 - Math.cos(Math.PI * x))) / 2),
    extrapolate: 'clamp',
  });
}
export function windowAt(p: Animated.Value, start: number, end: number, fade = 0.0001) {
  return Animated.subtract(tween(p, start - fade, start), tween(p, end, end + fade));
}

export const center = { alignItems: 'center', justifyContent: 'center' } as const;
export const row = { flexDirection: 'row', alignItems: 'center' } as const;
export function Label({
  size = 16,
  weight = 'regular',
  color,
  style,
  ...props
}: TextProps & {
  size?: number;
  weight?: Parameters<typeof font.body>[1];
  color?: string;
}) {
  const c = useColors();
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      allowFontScaling={false}
      style={[font.body(size, weight), { includeFontPadding: false, color: color ?? c.textPrimary }, style]}
      {...props}
    />
  );
}

type Motion = Animated.AnimatedInterpolation<number>;
export function Finger({ x, y, opacity }: { x: Motion; y: Motion; opacity: Motion }) {
  const c = useColors();
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: -17,
        top: -17,
        width: 34,
        height: 34,
        borderRadius: 17,
        borderWidth: 2,
        borderColor: c.surfaceCard,
        opacity,
        transform: [{ translateX: x }, { translateY: y }],
      }}
    >
      <View style={{ flex: 1, borderRadius: 17, backgroundColor: c.textPrimary, opacity: 0.22 }} />
    </Animated.View>
  );
}

export function Tap({ p, x, y, start, end, out }: { p: Animated.Value; x: number; y: number; start: number; end: number; out: number }) {
  return (
    <Finger
      x={tween(p, start, end, x + 38, x + 4)}
      y={tween(p, start, end, y + 54, y + 8)}
      opacity={Animated.subtract(tween(p, start - 0.02, start + 0.03), tween(p, out, out + 0.04))}
    />
  );
}
