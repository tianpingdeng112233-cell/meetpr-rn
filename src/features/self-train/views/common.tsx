import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useState, type ReactNode, type ComponentProps } from 'react';
import { View, Text, Pressable, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';
import { font, useColors } from '@/design';
import { exerciseDisplayName, getLocale, t } from '@/i18n';
import { autoName } from '../calculations';
import type { Catalog } from '../history';
import type { Workout } from '../engine';
export { Icon };
export const layout = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  page: { padding: 18, gap: 12, paddingBottom: 30 },
  middle: { alignItems: 'center', justifyContent: 'center' },
  button: {
    minHeight: 52,
    borderWidth: 1.3,
    borderRadius: 28,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
});
export function Label({
  children,
  size = 15,
  bold,
  mono,
  color,
  style,
  lines,
  fit,
}: {
  children: ReactNode;
  size?: number;
  bold?: boolean;
  mono?: boolean;
  color?: string;
  style?: TextStyle;
  lines?: number;
  fit?: boolean;
}) {
  const c = useColors();
  return (
    <Text
      numberOfLines={fit ? 1 : lines}
      adjustsFontSizeToFit={fit}
      style={[
        mono ? font.mono(size, bold ? 'bold' : 'medium') : font.body(size, bold ? 'bold' : 'regular'),
        { color: color ?? c.textPrimary, flexShrink: 1 },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Panel({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useColors();
  return (
    <View style={[{ backgroundColor: c.surfaceCard, borderRadius: 16, padding: 16, gap: 8 }, style]}>
      {children}
    </View>
  );
}
export function ActionButton({
  title,
  onPress,
  id,
  icon,
  secondary,
  style,
  disabled,
}: {
  title: string;
  onPress: () => void;
  id?: string;
  icon?: ComponentProps<typeof Icon>['name'];
  secondary?: boolean;
  style?: ViewStyle;
  disabled?: boolean;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      accessibilityLabel={title}
      testID={id}
      onPress={onPress}
      style={({ pressed }) => [
        layout.button,
        {
          opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
          borderColor: secondary ? c.borderDefault : c.gold500,
          backgroundColor: secondary ? c.surfaceCard : c.selfAction,
        },
        style,
      ]}
    >
      {icon && <Icon name={icon} size={20} color={c.finishInk} />}
      <Label size={16} bold color={secondary ? c.textPrimary : c.finishInk} style={{ textAlign: 'center' }}>
        {title}
      </Label>
    </Pressable>
  );
}
export function useNow() {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
export function dateText(date: string, weekday = false) {
  const day = new Date(date + 'T12:00:00');
  const locale = getLocale();
  if (weekday && locale !== 'en') {
    const stamp = day.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    return stamp + ' ' + day.toLocaleDateString(locale, { weekday: 'short' });
  }
  return day.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    weekday: weekday ? 'short' : undefined,
  });
}
export const exerciseTitle = (catalog: Catalog, id: string) =>
  catalog[id] ? exerciseDisplayName(catalog[id]) : '—';
export function titleOf(w: Workout, catalog: Catalog) {
  if (w.nameSource !== 'automatic' && w.name) return w.name;
  return autoName(w.exercises.map((e) => catalog[e.exercise_id]).filter(Boolean));
}
export function progress(w: Workout) {
  const sets = w.exercises.flatMap((e) => e.sets).filter((s) => !s.is_warmup);
  const done = sets.filter((s) => s.completed_at).length;
  return { done, all: sets.length, width: `${(100 * done) / Math.max(1, sets.length)}%` as const };
}
export type Notice = { message: string; switching?: boolean; undo?: () => Promise<boolean> };

export function PageHeader({
  title,
  subtitle,
  back,
  children,
}: {
  title: string;
  subtitle?: string;
  back: () => void;
  children?: ReactNode;
}) {
  const c = useColors();
  return (
    <View style={[layout.row, { paddingHorizontal: 14, paddingVertical: 8 }]}>
      <Pressable
        testID="page-back"
        accessibilityRole="button"
        accessibilityLabel={t('meet.back')}
        onPress={back}
        style={[
          layout.middle,
          { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceCard, elevation: 2 },
        ]}
      >
        <Icon name="chevron-left" size={22} color={c.textPrimary} />
      </Pressable>
      <View style={[layout.middle, { flex: 1 }]}>
        <View style={[layout.row, { gap: 0 }]}>
          <Label size={17} bold style={{ textAlign: 'center' }}>
            {title}
          </Label>
          {children}
        </View>
        {!!subtitle && (
          <Label size={13} color={c.textSecondary}>
            {subtitle}
          </Label>
        )}
      </View>
      <View style={{ width: 44 }} />
    </View>
  );
}
