import Feather from '@expo/vector-icons/Feather';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useColors } from '@/design/theme';
import { font } from '@/design/tokens';
import { getLocale } from '@/i18n';
import { cellWidth, labelSize, maxSegments, moveSize, segmentHeight, type CalendarDays, type CalendarEntry, type CalendarMode, type Week } from './viewport';

export function Weekdays() {
  const c = useColors();
  const locale = getLocale();
  const format = new Intl.DateTimeFormat(locale, { weekday: locale === 'en' ? 'short' : 'narrow' });
  return <View style={[s.week, { backgroundColor: c.surfaceCard, minHeight: 28 }]}>
    {Array.from({ length: 7 }, (_, i) => <Text maxFontSizeMultiplier={1.3} key={i} style={{
      ...font.body(13, 'semibold'), flex: 1, textAlign: 'center', color: i > 4 ? c.pickerMuted : c.textPrimary,
    }}>{format.format(new Date(2026, 0, i + 5))}</Text>)}
  </View>;
}

function Entry({ entry, mode, id, width, scale, fallback }: {
  entry: CalendarEntry; mode: CalendarMode; id: string; width: number; scale: number; fallback?: () => void;
}) {
  const c = useColors();
  // A line height ignores maxFontSizeMultiplier, so scale both here to keep them together.
  const type = (size: number, weight: 'medium' | 'semibold' | 'bold', line: number) =>
    ({ ...font.body(size * scale, weight), lineHeight: line * scale, includeFontPadding: false });
  const compact = mode === 'list';
  const press = compact ? undefined : entry.onPress ?? fallback;
  const common = { testID: 'entry-' + id, accessibilityLabel: entry.accessibilityLabel ?? entry.text,
    accessibilityRole: 'button' as const, onPress: press, disabled: !press, feedback: 'none' as const };
  if (entry.kind === 'jump') return <Pressable {...common} style={[s.jump, { height: compact ? 13 * scale : 4 + 16 * scale }]}>
    <Feather name="corner-down-right" color={c.pickerMuted} size={11} />
    <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={{ ...type(compact ? 10 : 11, 'medium', 13),
      flexShrink: 1, color: c.textMuted }}>{entry.text}</Text>
  </Pressable>;

  const solid = entry.style === 'solid', pending = entry.style === 'outline';
  const color = solid ? c.calendarInk : pending ? c.textMuted : c.successSoft;
  const label = labelSize(entry.text, width, scale);
  return <>
    <Pressable {...common} style={[s.label, {
      height: compact ? 14 * scale : label.height,
      backgroundColor: !compact && solid ? c.calendarLabel : c.surfaceCard,
      borderWidth: compact || solid ? 0 : 1.2, borderColor: pending ? c.calendarOutline : c.success,
    }]}>
      <Text numberOfLines={compact ? 1 : label.count} adjustsFontSizeToFit allowFontScaling={false}
        style={{ ...type(11.5, 'semibold', 14), textAlign: 'center', letterSpacing: -0.1, color }}>{entry.text}</Text>
    </Pressable>
    {(mode === 'moves' || mode === 'detail') && entry.moves?.map((move, index) => {
      const action = move.onPress ?? press;
      const segments = mode === 'detail' ? move.segments ?? [] : [];
      const size = moveSize(move, width, scale, mode);
      const ink = pending ? c.textMuted : c.textPrimary;
      return <Pressable key={index} testID={`move-${id}-${index}`} accessibilityRole="button" disabled={!action} accessibilityLabel={move.accessibilityLabel}
        feedback="none" onPress={action} style={{ borderRadius: 5, borderWidth: pending ? 1 : 0, borderColor: c.calendarLine,
          paddingHorizontal: pending ? 1 : 2, paddingVertical: pending ? 2 : 3, backgroundColor: pending ? c.surfaceCard : c.calendarMove }}>
        <Text numberOfLines={size.count} allowFontScaling={false} style={[type(10.5, 'medium', 13), s.move, { color: ink, height: size.nameHeight }]}>{move.name}</Text>
        {segments.slice(0, maxSegments).map((part, i) => <Text key={i} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}
          style={[type(10.5, 'medium', 13), s.move, { height: segmentHeight(scale), marginTop: 1, color: c.textSecondary, letterSpacing: -0.4 }]}>
          {part.setsReps}{' '}<Text allowFontScaling={false} style={{ ...font.body(10.5 * scale, 'bold'), color: ink }}>{part.weight + (i === maxSegments - 1 && segments.length > maxSegments ? '…' : '')}</Text>
        </Text>)}
      </Pressable>;
    })}
  </>;
}

// Building a formatter is slow, and a grid mounts twenty rows at once.
const formats = new Map<string, Intl.DateTimeFormat>();
function fullDate(locale: string) {
  const known = formats.get(locale) ?? new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
  formats.set(locale, known);
  return known;
}

export const WeekRow = memo(function WeekRow({ week, mode, days, today, width, scale, selected, select }: {
  week: Week; mode: CalendarMode; days: CalendarDays; today: string; width: number; scale: number;
  selected?: string; select?: (date: string) => void;
}) {
  const c = useColors();
  const compact = mode === 'list';
  const format = fullDate(getLocale());
  return <View style={[s.week, { flex: compact ? undefined : 1, minHeight: compact ? 51 : undefined,
    borderTopWidth: 1, borderColor: compact ? c.borderHairline : c.calendarLine }]}>
    {week.map((date, column) => {
      // Same padding as a day, or the days beside it drift off their columns.
      if (!date) return <View key={column} style={{ flex: 1, paddingHorizontal: 1 }} />;
      const entries = days[date]?.entries ?? [];
      const action = select ? () => select(date) : days[date]?.onPress;
      const now = date === today, filled = compact ? selected === date : now;
      const size = compact ? 28 : 32;
      const [year, month, day] = date.split('-').map(Number);
      const label = [format.format(new Date(year, month - 1, day)), ...entries.map(x => x.accessibilityLabel ?? x.text)].join(', ');
      return <Pressable key={date} testID={'day-' + date} accessibilityRole={action ? 'button' : 'text'}
        accessible accessibilityLabel={label} accessibilityState={{ selected: selected === date }}
        disabled={!action} feedback="none" onPress={action} style={{ flex: 1, alignSelf: 'stretch', paddingHorizontal: 1,
          paddingTop: compact ? 3 : 8, paddingBottom: compact ? 4 : 8, gap: compact ? 1 : 3 }}>
        <View style={[s.date, { width: size, height: size, marginBottom: compact ? 0 : 2,
          backgroundColor: filled ? c.gold500 : c.surfaceCard, borderWidth: now && compact ? 1.6 : 0, borderColor: c.gold500 }]}>
          <Text adjustsFontSizeToFit numberOfLines={1} maxFontSizeMultiplier={1.3}
            style={{ ...font.body(compact ? 15.5 : 17, 'semibold'), includeFontPadding: false,
              color: filled ? c.inkOnGold : now ? c.goldText : date > today && !entries.length ? c.textDisabled : column > 4 ? c.pickerMuted : c.textPrimary }}>{day}</Text>
        </View>
        {(compact ? entries.slice(0, 1) : entries).map((entry, i) =>
          <Entry key={i} entry={entry} mode={mode} id={date + '-' + i} width={cellWidth(width)} scale={scale} fallback={action} />)}
      </Pressable>;
    })}
  </View>;
});

const s = StyleSheet.create({
  week: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  date: { alignSelf: 'center', borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  jump: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 1 },
  label: { justifyContent: 'center', borderRadius: 6 },
  move: { letterSpacing: -0.2 },
});
