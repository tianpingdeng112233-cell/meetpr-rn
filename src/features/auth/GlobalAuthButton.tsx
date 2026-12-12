import { ActivityIndicator, Text, type PressableProps } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import Svg, { Path } from 'react-native-svg';

import { font, palette, useTheme } from '@/design';
import { authTypography } from './auth-typography';

type GlobalAuthButtonProps = Pick<PressableProps, 'onPress' | 'disabled'> & { label: string; login?: boolean; loading?: boolean };

export function GlobalAuthButton({ label, login = false, loading = false, disabled = false, onPress }: GlobalAuthButtonProps) {
  const { colors, scheme } = useTheme();
  const loginInk = scheme === 'light' ? colors.textPrimary : colors.bgBase;
  const foreground = login ? loginInk : disabled ? colors.textDisabled : colors.inkOnGold;
  const blocked = disabled || loading;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: blocked, busy: loading }}
    disabled={blocked} feedback={login && blocked ? 'none' : 'standard'} onPress={onPress} style={{
      opacity: login && blocked ? 0.4 : 1,
      minHeight: login ? 52 : 54, borderRadius: 14, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
      backgroundColor: login ? palette.gold500.light : disabled ? colors.surfaceRaised : colors.gold500,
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
