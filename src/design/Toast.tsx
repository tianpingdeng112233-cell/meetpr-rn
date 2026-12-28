import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { useColors } from './theme';
import { font, radius } from './tokens';

type ToastStyle = boolean | 'receipt' | 'notice';
const useToast = create<{ message: string | null; revision: number; variant: ToastStyle }>(() => ({ message: null, revision: 0, variant: false }));
export function showToast(message: string | null, variant: ToastStyle = false) {
  if (message) useToast.setState(state => ({ message, variant, revision: state.revision + 1 }));
}

export function dismissToast() {
  useToast.setState({ message: null });
}

export function useNoticeToastVisible() {
  return useToast(state => state.variant === 'notice' && !!state.message);
}

export function Toast() {
  const { message, revision, variant } = useToast();
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(dismissToast, typeof variant === 'string' ? 2600 : variant ? 2000 : 3000);
    return () => clearTimeout(timer);
  }, [message, revision, variant]);
  return message ? <ToastMessage message={message} variant={variant} /> : null;
}

function ToastMessage({ message, variant }: { message: string; variant: ToastStyle }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  if (typeof variant === 'string') return <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + 76, maxWidth: '92%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.textPrimary, paddingHorizontal: 18, paddingVertical: 11, borderRadius: radius.pill, elevation: 4 }}>
    <MaterialCommunityIcons name={variant === 'receipt' ? 'check' : 'alert-circle-outline'} size={16} color={colors.surfaceCard} />
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ flexShrink: 1, ...font.body(14, 'medium'), color: colors.surfaceCard }}>{message}</Text>
  </View>;
  return <View pointerEvents="none" style={[styles.container, variant ? { top: insets.top + 12, backgroundColor: colors.holdTrack, borderColor: colors.gold500, borderRadius: radius.pill } : { bottom: insets.bottom + 20, backgroundColor: colors.surfaceElevated, borderColor: colors.borderDefault }]}>
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ ...font.body(14), color: variant ? colors.gold500 : colors.textPrimary }}>{message}</Text>
  </View>;
}
const styles = StyleSheet.create({
  container: { position: 'absolute', left: 20, right: 20, padding: 16, borderWidth: 1, borderRadius: radius.card },
});
