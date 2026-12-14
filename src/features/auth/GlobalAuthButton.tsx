import { ActivityIndicator, Text, type PressableProps } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import Svg, { Path } from 'react-native-svg';

import { font, useTheme } from '@/design';
import { authTypography } from './auth-typography';

const loginColors = {
  light: {
    enabled: { backgroundColor: '#E3B57C', foreground: '#4A2E0C' },
    disabled: { backgroundColor: '#EFD9BD', foreground: '#A08667' },
  },
  dark: {
    enabled: { backgroundColor: '#8A5A22', foreground: '#FFF4E6' },
    disabled: { backgroundColor: '#4A3018', foreground: '#8F7458' },
  },
} as const;

type GlobalAuthButtonProps = Pick<PressableProps, 'onPress' | 'disabled'> & { label: string; login?: boolean; loading?: boolean };

export function GlobalAuthButton({ label, login = false, loading = false, disabled = false, onPress }: GlobalAuthButtonProps) {
  const { colors, scheme } = useTheme();
  const { backgroundColor, foreground } = login
    ? loginColors[scheme][disabled && !loading ? 'disabled' : 'enabled']
    : disabled
      ? { backgroundColor: colors.surfaceRaised, foreground: colors.textDisabled }
      : { backgroundColor: colors.gold500, foreground: colors.inkOnGold };
  const blocked = disabled || loading;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: blocked, busy: loading }}
    disabled={blocked} feedback={login && blocked ? 'none' : 'standard'} onPress={onPress} style={{
      minHeight: login ? 52 : 54, borderRadius: 14, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
      backgroundColor,
      ...(!disabled && !login ? { shadowColor: colors.gold500, shadowOpacity: 0.22, shadowRadius: 9, shadowOffset: { width: 0, height: 6 }, elevation: 4 } : {}),
    }}>
    {loading ? <ActivityIndicator color={foreground} /> : <>
      <Text style={{ ...font.body(16, 'bold'), letterSpacing: 0.32, ...authTypography('button'), color: foreground }}>{label}</Text>
      {!login && <Svg width={16} height={16} viewBox="0 0 24 24" accessible={false}>
        <Path d="M4 12H20M13 5L20 12 13 19" stroke={foreground} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>}
    </>}
  </Pressable>;
}
