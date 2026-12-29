import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { font } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';

type Icon = ComponentProps<typeof MaterialCommunityIcons>['name'];
export function RoundButton({ icon, label, onPress, disabled }: {
  icon: Icon; label: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
    hitSlop={3} style={[styles.round, disabled && { opacity: .4 }]}>
    <MaterialCommunityIcons name={icon} color="white" size={22} />
  </Pressable>;
}

export function Pill({ label, onPress, kind = 'gold', disabled, icon, small }: {
  label: string; onPress: () => void; kind?: 'gold' | 'outline' | 'light'; disabled?: boolean; icon?: Icon; small?: boolean;
}) {
  const color = { gold: '#111827', outline: '#FFCB45', light: '#9A4A06' }[kind];
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled}
    style={[styles.pill, styles[kind], small && { minHeight: 40, paddingHorizontal: 12 }, disabled && { opacity: .65 }]}>
    {icon && <MaterialCommunityIcons name={icon} color={color} size={18} />}
    <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.35}
      style={{ ...font.body(small ? 14 : 15, 'bold'), color, flexShrink: 1 }}>{label}</Text>
  </Pressable>;
}

export function SpeedHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: React.ReactNode }) {
  return <View style={styles.header}>
    <RoundButton icon="chevron-left" label={t('vbt.back')} onPress={onBack} />
    <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, ...font.body(17, 'bold'),
      textAlign: right ? 'left' : 'center', color: 'white' }}>{title}</Text>
    {right ?? <View style={{ width: 42 }} />}
  </View>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  round: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#1B1C2099', borderWidth: 1, borderColor: '#FFFFFF2E',
    alignItems: 'center', justifyContent: 'center' },
  pill: { minHeight: 46, borderRadius: 28, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 6, maxWidth: '100%' },
  gold: { backgroundColor: '#FFB800' },
  outline: { backgroundColor: '#0C0C0ECA', borderColor: '#FFB80099', borderWidth: 1 },
  light: { backgroundColor: '#FFF6DC', borderWidth: 1.5, borderColor: '#E9B45C', minHeight: 52 },
});
