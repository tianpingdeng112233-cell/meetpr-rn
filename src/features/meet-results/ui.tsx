import { Text, View, type TextProps } from 'react-native';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { lifts, type MeetSummary } from '@/api/domains/meet-results';

export const kg = (value: string | number | null, missing = '—') => value === null ? missing : String(Number(value));
export const row = { flexDirection: 'row', alignItems: 'center', gap: 8 } as const;
export const page = { padding: 18, gap: 14, paddingBottom: 32 };
export function Copy({ size = 15, bold, mono, muted, gold, style, ...props }: TextProps & {
  size?: number; bold?: boolean; mono?: boolean; muted?: boolean; gold?: boolean;
}) {
  const c = useColors();
  return <Text {...props} style={[(mono ? font.mono : font.body)(size, bold ? 'bold' : 'regular'),
    { color: gold ? c.goldText : muted ? c.textSecondary : c.textPrimary }, style]} />;
}
export function Pill({ label, selected, onPress, compact = false }: {
  label: string; selected?: boolean; onPress: () => void; compact?: boolean;
}) {
  const c = useColors();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={{ alignItems: 'center', justifyContent: 'center', borderRadius: 16, minHeight: 40,
      flexGrow: compact ? 0 : 1, paddingHorizontal: 10, backgroundColor: selected ? c.ctaBackground : c.surfaceCard,
      borderWidth: 1, borderColor: selected ? c.ctaBackground : c.borderSubtle }}>
    <Copy size={13} bold style={{ color: selected ? c.ctaText : c.textPrimary }}>{label}</Copy>
  </Pressable>;
}
export function Place({ place }: { place: number | null }) {
  const c = useColors();
  return place === null ? null : <View accessibilityLabel={t('meet.rank', [place])}
    style={{ backgroundColor: c.goldSoft, borderRadius: 24, minWidth: 30, height: 30, paddingHorizontal: 5,
      justifyContent: 'center', alignItems: 'center' }}><Copy bold gold mono>{place}</Copy></View>;
}
export const breakdown = (meet: MeetSummary) => lifts.map(lift => t(`meet.${lift}`) + ' ' + kg(meet[`${lift}_best_kg`], '×')).join(' · ');
export const meetClass = (meet: MeetSummary) => meet.federation + ' ' + meet.weight_class + ' kg';
