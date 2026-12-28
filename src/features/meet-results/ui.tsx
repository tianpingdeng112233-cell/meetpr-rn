import type { PropsWithChildren } from 'react';
import { ActivityIndicator, Text, View, type TextProps } from 'react-native';
import { font, useColors, useTheme } from '@/design';
import type { MeetEvent } from '@/domain/meet/event';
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
const primaryColors = {
  light: { enabled: ['#E3B57C', '#4A2E0C'], disabled: ['#EFD9BD', '#A08667'] },
  dark: { enabled: ['#8A5A22', '#FFF4E6'], disabled: ['#4A3018', '#8F7458'] },
} as const;

export function MeetButton({ label, onPress, disabled = false, loading = false, variant }: {
  label: string; onPress: () => void; disabled?: boolean; loading?: boolean; variant?: 'pad' | 'details';
}) {
  const { scheme } = useTheme();
  const blocked = disabled || loading;
  const [backgroundColor, color] = primaryColors[scheme][blocked ? 'disabled' : 'enabled'];
  const pad = variant === 'pad';
  const details = variant === 'details';
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={blocked} feedback={blocked ? 'none' : 'standard'}
    accessibilityState={{ disabled: blocked, busy: loading }} onPress={onPress}
    style={{ backgroundColor, minHeight: details ? 56 : 52, borderRadius: pad ? 18 : 99, flex: pad ? 1 : undefined,
      alignSelf: details ? 'center' : 'stretch', maxWidth: '100%', alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: pad ? 4 : details ? 40 : 16 }}>
    {loading ? <ActivityIndicator color={color} /> : <Copy bold size={details ? 18 : 17} style={{ color, textAlign: 'center' }}>{label}</Copy>}
  </Pressable>;
}

export function Segments({ children }: PropsWithChildren) {
  const c = useColors();
  return <View style={{ flexDirection: 'row', maxWidth: '100%', padding: 3, borderRadius: 99, backgroundColor: c.surfaceKey }}>
    {children}
  </View>;
}

export function Pill({ label, selected, onPress, compact = false, size = 14, height, ratio }: {
  label: string; selected?: boolean; onPress: () => void; compact?: boolean;
  size?: number; height?: number; ratio?: number;
}) {
  const c = useColors();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={{ alignItems: 'center', justifyContent: 'center', borderRadius: 99, minHeight: height ?? (compact ? 32 : 44),
      flex: ratio, flexGrow: ratio ?? (compact ? 0 : 1), flexShrink: compact ? 1 : 0, paddingHorizontal: compact ? 10 : 3,
      backgroundColor: selected ? c.softGoldButton : c.surfaceCard,
      borderWidth: selected ? 1.5 : 1, borderColor: selected ? c.gold500 : c.borderSubtle }}>
    <Copy size={compact ? 13 : size} bold style={{ textAlign: 'center', color: selected ? c.calendarInk : c.textPrimary }}>{label}</Copy>
  </Pressable>;
}

export function EventPicker({ event, onChange }: { event: MeetEvent; onChange: (event: MeetEvent) => void }) {
  const single = event !== 'three_lift';
  return <View style={{ gap: 10 }}>
    <Copy muted bold size={13}>{t('meet.event')}</Copy>
    <View style={[row, { gap: 10 }]}>
      <Pill label={t('meet.threeLift')} height={58} size={19} ratio={1.35} selected={!single} onPress={() => onChange('three_lift')} />
      <Pill label={t('meet.singleLift')} height={46} size={15} ratio={1} selected={single} onPress={() => onChange(single ? event : 'bench')} />
    </View>
    {single && <View style={[row, { gap: 10 }]}>
      <Pill label={t('meet.benchOnly')} ratio={1} selected={event === 'bench'} onPress={() => onChange('bench')} />
      <Pill label={t('meet.deadliftOnly')} ratio={1} selected={event === 'deadlift'} onPress={() => onChange('deadlift')} />
    </View>}
  </View>;
}
export function MeetLoadState({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return <View style={page}>
    <Copy size={14} muted>{t(failed ? 'student.trainingHistoryView.copy022' : 'student.trainingHistoryView.copy021')}</Copy>
    {failed && <MeetButton label={t('student.trainingHistoryView.copy023')} onPress={onRetry} />}
  </View>;
}

export function Place({ place }: { place: number | null }) {
  const c = useColors();
  return place === null ? null : <View accessibilityLabel={t('meet.rank', [place])}
    style={{ backgroundColor: c.goldSoft, borderRadius: 24, minWidth: 30, height: 30, paddingHorizontal: 5,
      justifyContent: 'center', alignItems: 'center' }}><Copy bold gold mono>{place}</Copy></View>;
}
export const breakdown = (meet: MeetSummary) => lifts.map(lift => t(`meet.${lift}`) + ' ' + kg(meet[`${lift}_best_kg`], '×')).join(' · ');
export const meetClass = (meet: MeetSummary) => meet.federation + ' ' + meet.weight_class + ' kg';
