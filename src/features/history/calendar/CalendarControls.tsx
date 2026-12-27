import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState, type ReactNode } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { StyleSheet, Text, View, type TextStyle, type StyleProp } from 'react-native';
import { useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { getLocale, t } from '@/i18n';
import type { TrainingStatus } from './calendar-model';
import type { Scope } from './calendar-statistics';

export const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fill: { flex: 1 },
  end: { textAlign: 'right' },
  middle: { textAlign: 'center' },
  tab: { minWidth: 49, height: 31, paddingHorizontal: 8, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});

export function Label({ children, size = 14, strong = false, muted = false, style, lines = 1 }: {
  children: ReactNode; size?: number; strong?: boolean; muted?: boolean; style?: StyleProp<TextStyle>; lines?: number;
}) {
  const colors = useColors();
  return <Text numberOfLines={lines} adjustsFontSizeToFit minimumFontScale={0.73} maxFontSizeMultiplier={1.35}
    style={[{ fontSize: size, fontVariant: ['tabular-nums'], includeFontPadding: false, fontWeight: strong ? '700' : '400',
      color: muted ? colors.textTertiary : colors.textPrimary }, style]}>{children}</Text>;
}

const englishMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthName(date: string) {
  const month = Number(date.slice(5, 7));
  return getLocale() === 'en' ? englishMonths[month - 1] : t('student.calendar.monthLabel', [month]);
}
export function dateName(date: string) {
  return t('student.calendar.dateLabel', [getLocale() === 'en' ? monthName(date) : Number(date.slice(5, 7)), Number(date.slice(8))]);
}
export const weekdayName = (column: number) => new Date(2026, 0, 5 + column).toLocaleDateString(getLocale(), { weekday: 'short' });
export const numberText = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 });

export function Marker({ status, size = 14 }: { status: TrainingStatus; size?: number }) {
  const colors = useColors();
  if (status === 'complete') return <MaterialCommunityIcons name="check-circle" size={size} color={colors.success} />;
  return <View style={[styles.center, { width: size - 2, height: size - 2, borderRadius: size, borderWidth: status === 'active' ? 2 : 1,
    borderColor: status === 'active' ? colors.gold400 : colors.chartLine }]}>
    {status === 'active' && <View style={{ width: size * 0.35, height: size * 0.35, borderRadius: size, backgroundColor: colors.gold400 }} />}
  </View>;
}

export function StatusLabel({ status, extended = false }: { status: TrainingStatus; extended?: boolean }) {
  return <View style={[styles.row, { gap: 4 }]}><Marker status={status} />
    <Label muted size={extended ? 14 : 12} strong={extended}>{status === 'complete' ?
      t(extended ? 'student.calendar.completed' : 'student.calendar.complete') :
      t(status === 'active' ? 'student.calendar.active' : 'student.calendar.pending')}</Label>
  </View>;
}

export function PageBar({ title, onBack }: { title: string; onBack: () => void }) {
  const colors = useColors();
  return <View style={[styles.center, { minHeight: 50, borderBottomColor: colors.borderDefault, borderBottomWidth: 1 }]}>
    <Pressable testID="calendar-back" accessibilityRole="button" accessibilityLabel={t('student.calendar.calendar')} onPress={onBack}
      style={[styles.row, { position: 'absolute', left: 8, minHeight: 44, minWidth: 64 }]}>
      <MaterialCommunityIcons name="chevron-left" size={20} color={colors.textPrimary} /><Label size={15}>{t('student.calendar.calendar')}</Label>
    </Pressable>
    <Label size={17} strong>{title}</Label>
  </View>;
}

export function ScopeSwitch({ scope, change, focused }: { scope: Scope; change: (scope: Scope) => void; focused?: boolean }) {
  const colors = useColors();
  return <View style={[styles.row, { padding: 3, borderRadius: 22, backgroundColor: colors.surfaceRaised }]}>
    {(['month', 'year'] as const).map(option => <Pressable accessibilityRole="button" accessibilityState={{ selected: option === scope }}
      accessibilityHint={option === 'month' && scope === 'month' && focused != null
        ? t(focused ? 'student.calendar.showMonth' : 'student.calendar.showDay') : undefined}
      key={option} onPress={() => change(option)} hitSlop={6} testID={'calendar-' + option}
      style={[styles.tab, option === scope && { backgroundColor: colors.surfaceElevated, elevation: 2 }]}>
      <Label muted={option !== scope} strong={option === scope} size={13}>{t(option === 'month' ? 'student.calendar.month' : 'student.calendar.year')}</Label>
    </Pressable>)}
  </View>;
}

export function PeriodPicker({ date, scope, stats, select }: {
  date: string; scope: Scope; stats?: boolean; select: (next: string) => void;
}) {
  const colors = useColors();
  const [picker, setPicker] = useState<{ year: number; years: boolean } | null>(null);
  const year = Number(date.slice(0, 4));
  const label = t('student.calendar.yearLabel', [year]);
  const heading = scope === 'year' ? label : !stats ? monthName(date) :
    getLocale() === 'en' ? monthName(date) + ' ' + label : label + monthName(date);
  const base = picker?.years ? picker.year - picker.year % 12 : picker?.year ?? year;
  return <>
    <Pressable testID="calendar-picker" onPress={() => setPicker({ year, years: scope === 'year' })}
      accessibilityRole="button" accessibilityLabel={heading} style={[styles.row, { minHeight: 44, minWidth: 65, gap: 2 }]}>
      <Label strong size={stats ? 21 : 25}>{heading}</Label><MaterialCommunityIcons name="chevron-down" color={colors.textSecondary} size={18} />
    </Pressable>
    {picker && <Modal transparent animationType="fade" visible onRequestClose={() => setPicker(null)}>
      <Pressable feedback="none" style={{ flex: 1, backgroundColor: colors.cardShadow, paddingHorizontal: 12, paddingTop: stats ? 110 : 60 }}
        onPress={() => setPicker(null)}>
        <View style={{ width: '95%', maxWidth: 350, padding: 12, backgroundColor: colors.surfaceElevated, borderRadius: 23, elevation: 12 }}>
          <View style={styles.between}>
            {[-1, 0, 1].map(delta => delta === 0
              ? <Pressable key={delta} style={[styles.row, { minHeight: 44 }]} onPress={() => setPicker({ ...picker, years: true })}>
                <Label strong size={18}>{picker.years ? base + ' – ' + (base + 11) : t('student.calendar.yearLabel', [base])}</Label>
                {!picker.years && <MaterialCommunityIcons name="chevron-down" color={colors.textSecondary} size={18} />}
              </Pressable>
              : <Pressable key={delta} style={[styles.center, { width: 44, height: 44 }]} accessibilityRole="button"
                accessibilityLabel={t(delta < 0 ? 'student.calendar.previous' : 'student.calendar.next')}
                onPress={() => setPicker({ ...picker, year: Math.max(1970, Math.min(2099, picker.year + delta * (picker.years ? 12 : 1))) })}>
                <MaterialCommunityIcons name={delta < 0 ? 'chevron-left' : 'chevron-right'} color={colors.textPrimary} size={22} />
              </Pressable>)}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {Array.from({ length: 12 }, (_, i) => {
              const next = picker.years ? base + i : base;
              const value = next + '-' + (picker.years ? date.slice(5, 7) : String(i + 1).padStart(2, '0')) + '-01';
              const selected = picker.years ? next === year : value.slice(0, 7) === date.slice(0, 7);
              return <Pressable key={i} disabled={next < 1970 || next > 2099} accessibilityRole="button" accessibilityState={{ selected }}
                style={[styles.center, { minHeight: 46, width: '25%', borderRadius: 24 }, selected && { backgroundColor: colors.surfaceRaised }]}
                onPress={() => {
                  if (picker.years && scope === 'month') setPicker({ year: next, years: false });
                  else { setPicker(null); select(value); }
                }}><Label size={16} strong={selected}>{picker.years ? next : monthName(value)}</Label></Pressable>;
            })}
          </View>
        </View>
      </Pressable>
    </Modal>}
  </>;
}
