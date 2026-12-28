import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, ScrollView, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';

import { Card, useColors, useTheme, type Colors, radius, spacing, typography } from '@/design';

import { dateText } from './model';

export type Choice<T extends string | number> = {
  label: string;
  subtitle?: string;
  value: T;
};

export function FieldLabel({ children, error = false }: { children: ReactNode; error?: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return <Text accessibilityRole={error ? 'alert' : undefined} style={[styles.fieldLabel, error && { color: colors.danger }]}>{children}</Text>;
}

export function FormInput({ error, style, ...props }: TextInputProps & { error?: boolean }) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <TextInput
      placeholderTextColor={colors.textTertiary}
      style={[styles.input, error && styles.errorBorder, style]}
      {...props}
    />
  );
}

export function ChoiceGroup<T extends string | number>({
  choices,
  onChange,
  selected,
  error = false,
  layout = 'wrap',
  appearance = 'default',
  columns,
}: {
  choices: readonly Choice<T>[];
  onChange: (value: T) => void;
  selected: T | null;
  error?: boolean;
  layout?: 'wrap' | 'row' | 'segmented';
  appearance?: 'default' | 'meet';
  columns?: number;
}) {
  const { colors, scheme } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.wrap, layout !== 'wrap' && styles.choiceRow, layout === 'segmented' && styles.segmentedGroup]}>
      {choices.map((choice) => {
        const active = choice.value === selected;
        return (
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            key={String(choice.value)}
            onPress={() => onChange(choice.value)}
            style={[
              styles.choice,
              layout !== 'wrap' && styles.equalChoice,
              layout === 'segmented' && styles.segment,
              choice.subtitle && styles.choiceCard,
              active && styles.selected,
              active && layout === 'segmented' && styles.selectedSegment,
              active && layout === 'segmented' && scheme === 'dark' && styles.selectedSegmentDark,
              appearance === 'meet' && styles.meetChoice,
              appearance === 'meet' && active && styles.meetSelected,
              error && styles.errorBorder,
            ]}>
            <Text numberOfLines={appearance === 'meet' ? 1 : undefined} adjustsFontSizeToFit={appearance === 'meet'} minimumFontScale={appearance === 'meet' ? 0.85 : undefined} style={[styles.choiceText, layout !== 'wrap' && styles.equalChoiceText, layout === 'segmented' && styles.segmentText, active && styles.selectedText, appearance === 'meet' && styles.meetText, appearance === 'meet' && active && styles.meetSelectedText]}>
              {choice.label}
            </Text>
            {choice.subtitle ? (
              <Text style={styles.choiceSubtitle}>{choice.subtitle}</Text>
            ) : null}
          </Pressable>
        );
      })}
      {columns ? Array.from({ length: Math.max(0, columns - choices.length) }, (_, index) => <View key={`empty-${index}`} style={[styles.choice, styles.equalChoice, appearance === 'meet' && styles.meetChoice, { opacity: 0 }]} />) : null}
    </View>
  );
}

export function MultiChoice<T extends string>({
  choices,
  max,
  onChange,
  selected,
  disabled = false,
}: {
  choices: readonly Choice<T>[];
  max: number;
  onChange: (value: T[]) => void;
  selected: readonly T[];
  disabled?: boolean;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap}>
      {choices.map((choice) => {
        const active = selected.includes(choice.value);
        return (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: active, disabled }}
            feedback="none" disabled={disabled}
            key={choice.value}
            onPress={() => {
              if (disabled) return;
              if (active) onChange(selected.filter((value) => value !== choice.value));
              else if (selected.length < max) onChange([...selected, choice.value]);
            }}
            style={[styles.choice, { flex: 1, paddingHorizontal: 2, paddingVertical: 6, minHeight: 40, alignItems: 'center',
              borderRadius: radius.pill, backgroundColor: disabled ? colors.surfaceRaised : colors.surfaceCard },
              active && styles.selected]}>
            <Text style={{ ...typography.footnote, textAlign: 'center', color: disabled ? colors.textMuted : active ? colors.goldText : colors.textPrimary }}>
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Scale({
  error = false,
  footnote,
  labels,
  onChange,
  title,
  value,
}: {
  error?: boolean;
  footnote?: string;
  labels?: readonly [string, string];
  onChange: (value: number) => void;
  title: string;
  value: number | null;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Card style={[styles.scaleCard, error && styles.errorBorder]}>
      <Text style={styles.scaleTitle}>{title}</Text>
      <View style={styles.scaleRow}>
        {[1, 2, 3, 4, 5].map((number) => (
          <Pressable
            accessibilityLabel={`${title} ${number}`}
            key={number}
            onPress={() => onChange(number)}
            style={[styles.scaleDot, value === number && styles.selected]}>
            <Text style={[styles.choiceText, value === number && styles.selectedText]}>
              {number}
            </Text>
          </Pressable>
        ))}
      </View>
      {labels ? (
        <View style={styles.scaleEnds}>
          <Text style={styles.caption}>{labels[0]}</Text>
          <Text style={styles.caption}>{labels[1]}</Text>
        </View>
      ) : null}
      {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
    </Card>
  );
}

const SLIDER_HIT_WIDTH = 20;

/** Marks sit at the centres of fixed-width hit areas spread across the slider. */
export function sliderValueAt(x: number, width: number, min: number, max: number, step: number): number {
  const count = Math.round((max - min) / step);
  const usable = width - SLIDER_HIT_WIDTH;
  if (count <= 0 || usable <= 0) return min;
  const index = Math.min(count, Math.max(0, Math.round(((x - SLIDER_HIT_WIDTH / 2) / usable) * count)));
  return min + index * step;
}

export function DiscreteSlider({
  max,
  min,
  onChange,
  step = 1,
  value,
}: {
  max: number;
  min: number;
  onChange: (value: number) => void;
  step?: number;
  value: number;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const values = Array.from(
    { length: Math.round((max - min) / step) + 1 },
    (_, index) => min + index * step,
  );
  const progress = ((value - min) / (max - min)) * 100;
  const [width, setWidth] = useState(0);
  const startX = useRef(0);
  // The responder lives for the whole drag, so it reads the latest props instead of being rebuilt per value.
  const latest = useRef({ max, min, onChange, step, value, width });
  useEffect(() => { latest.current = { max, min, onChange, step, value, width }; });
  // PanResponder.create only stores callbacks; native events own all ref reads/writes.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    const select = (x: number) => {
      const current = latest.current;
      const next = sliderValueAt(x, current.width, current.min, current.max, current.step);
      if (next === current.value) return;
      current.value = next;
      current.onChange(next);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // Android's native ScrollView must be allowed to take a vertical drag.
      onShouldBlockNativeResponder: () => false,
      onPanResponderGrant: (event) => { startX.current = event.nativeEvent.locationX; select(startX.current); },
      onPanResponderMove: (_, gesture) => select(startX.current + gesture.dx),
    });
  });
  return (
    <View
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityRole="adjustable"
      accessibilityValue={{ max, min, now: value }}
      accessible
      onAccessibilityAction={(event) => {
        const next = value + (event.nativeEvent.actionName === 'increment' ? step : -step);
        if (next >= min && next <= max) onChange(next);
      }}
      style={styles.slider}>
      <View style={styles.sliderRail}>
        <View style={[styles.sliderFill, { width: `${progress}%` }]} />
      </View>
      <View {...pan.panHandlers} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.sliderMarks}>
        {values.map((candidate) => (
          <View key={candidate} pointerEvents="none" style={styles.sliderHit}>
            <View style={[styles.sliderMark, candidate === value && styles.sliderThumb]} />
          </View>
        ))}
      </View>
    </View>
  );
}

const ROW_HEIGHT = 42;

export function NumberWheel({
  onChange,
  options,
  value,
}: {
  onChange: (value: number) => void;
  options: readonly number[];
  value: number;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const initialIndex = Math.max(0, options.indexOf(value));
  return (
    <View style={styles.wheel}>
      <ScrollView
        contentContainerStyle={styles.wheelContent}
        contentOffset={{ x: 0, y: ROW_HEIGHT * initialIndex }}
        decelerationRate="fast"
        nestedScrollEnabled
        onMomentumScrollEnd={(event) => {
          const index = Math.round(event.nativeEvent.contentOffset.y / ROW_HEIGHT);
          const next = options[Math.max(0, Math.min(index, options.length - 1))];
          if (next !== undefined) onChange(next);
        }}
        showsVerticalScrollIndicator={false}
        snapToInterval={ROW_HEIGHT}>
        {options.map((item) => (
          <Pressable key={item} onPress={() => onChange(item)} style={styles.wheelRow}>
            <Text style={[styles.wheelText, item === value && styles.wheelSelected]}>
              {item}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <View pointerEvents="none" style={styles.wheelFocus} />
    </View>
  );
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function dateRangeOptions(min: number, max: number): number[] {
  return Array.from({ length: max - min + 1 }, (_, index) => min + index);
}

function clampDate(value: string, minDate: string, maxDate: string): string {
  return value < minDate ? minDate : value > maxDate ? maxDate : value;
}

export function DateWheel({
  maxDate = dateText(new Date()),
  minDate = '1930-01-01',
  onChange,
  value,
}: {
  maxDate?: string;
  minDate?: string;
  onChange: (value: string) => void;
  value: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const safeValue = clampDate(value, minDate, maxDate);
  const [year, month, day] = safeValue.split('-').map(Number);
  const [minYear, minMonth, minDay] = minDate.split('-').map(Number);
  const [maxYear, maxMonth, maxDay] = maxDate.split('-').map(Number);
  const firstMonth = year === minYear ? minMonth : 1;
  const lastMonth = year === maxYear ? maxMonth : 12;
  const firstDay = year === minYear && month === minMonth ? minDay : 1;
  const lastDay = year === maxYear && month === maxMonth ? maxDay : daysInMonth(year, month);
  const years = useMemo(() => dateRangeOptions(minYear, maxYear), [maxYear, minYear]);
  const months = useMemo(() => dateRangeOptions(firstMonth, lastMonth), [firstMonth, lastMonth]);
  const days = useMemo(() => dateRangeOptions(firstDay, lastDay), [firstDay, lastDay]);
  useEffect(() => {
    if (value !== safeValue) onChange(safeValue);
  }, [onChange, safeValue, value]);

  const setPart = (nextYear: number, nextMonth: number, nextDay: number) => {
    const safeDay = Math.min(nextDay, daysInMonth(nextYear, nextMonth));
    const next = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
    onChange(clampDate(next, minDate, maxDate));
  };
  return (
    <View style={styles.dateWheel}>
      <NumberWheel onChange={(next) => setPart(next, month, day)} options={years} value={year} />
      <NumberWheel onChange={(next) => setPart(year, next, day)} options={months} value={month} />
      <NumberWheel onChange={(next) => setPart(year, month, next)} options={days} value={day} />
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  fieldLabel: { color: colors.textPrimary, marginTop: spacing.sm, ...typography.bodyEmphasis },
  input: {
    backgroundColor: colors.bgInset,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    borderWidth: 1,
    color: colors.textPrimary,
    minHeight: 48,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    ...typography.body,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choiceRow: { flexWrap: 'nowrap' },
  equalChoice: { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm },
  equalChoiceText: { textAlign: 'center' },
  segmentedGroup: { backgroundColor: colors.bgStack, borderRadius: radius.pill, padding: spacing.point2, gap: spacing.zero },
  segment: { borderWidth: 0, borderRadius: radius.pill, backgroundColor: colors.bgStack },
  selectedSegment: { backgroundColor: colors.surfaceCard },
  selectedSegmentDark: { backgroundColor: colors.textDisabled },
  segmentText: { ...typography.footnote },
  choice: {
    backgroundColor: colors.bgInset,
    borderColor: colors.borderStrong,
    borderRadius: radius.lg,
    borderWidth: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
  },
  meetChoice: { paddingHorizontal: spacing.point2, backgroundColor: colors.surfaceCard, borderRadius: radius.pill,
    borderWidth: 1, borderColor: colors.borderSubtle },
  meetSelected: { backgroundColor: colors.softGoldButton, borderColor: colors.gold500, borderWidth: 1.5 },
  meetText: { ...typography.footnote },
  meetSelectedText: { color: colors.calendarInk },
  choiceCard: { flexBasis: '100%' },
  selected: { backgroundColor: colors.goldSoft, borderColor: colors.gold500 },
  errorBorder: { borderColor: colors.danger },
  choiceText: { color: colors.textSecondary, ...typography.body },
  selectedText: { color: colors.textPrimary },
  choiceSubtitle: { color: colors.textTertiary, marginTop: spacing.xs, ...typography.footnote },
  scaleCard: { gap: spacing.md, padding: spacing.base },
  scaleTitle: { color: colors.textPrimary, ...typography.bodyEmphasis },
  scaleRow: { flexDirection: 'row', justifyContent: 'space-between' },
  scaleDot: {
    alignItems: 'center',
    backgroundColor: colors.bgStack,
    borderColor: colors.borderStrong,
    borderRadius: radius.pill,
    borderWidth: 1,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  scaleEnds: { flexDirection: 'row', justifyContent: 'space-between' },
  caption: { color: colors.textTertiary, ...typography.caption },
  footnote: { color: colors.textSecondary, lineHeight: 18, ...typography.footnote },
  slider: { height: 48, justifyContent: 'center' },
  sliderRail: { backgroundColor: colors.bgStack, borderRadius: radius.pill, height: 4, left: 10, position: 'absolute', right: 10 },
  sliderFill: { backgroundColor: colors.gold500, borderRadius: radius.pill, height: 4 },
  sliderMarks: { flexDirection: 'row', justifyContent: 'space-between' },
  sliderHit: { alignItems: 'center', height: 44, justifyContent: 'center', width: SLIDER_HIT_WIDTH },
  sliderMark: { backgroundColor: colors.borderStrong, borderRadius: radius.pill, height: 8, width: 8 },
  sliderThumb: { backgroundColor: colors.gold500, borderColor: colors.textPrimary, borderWidth: 2, height: 20, width: 20 },
  dateWheel: { flexDirection: 'row', gap: spacing.sm },
  wheel: { flex: 1, height: ROW_HEIGHT * 3, overflow: 'hidden' },
  wheelContent: { paddingVertical: ROW_HEIGHT },
  wheelRow: { alignItems: 'center', height: ROW_HEIGHT, justifyContent: 'center' },
  wheelText: { color: colors.textTertiary, ...typography.body },
  wheelSelected: { color: colors.textPrimary, ...typography.bodyEmphasis },
  wheelFocus: {
    borderBottomColor: colors.borderStrong,
    borderTopColor: colors.borderStrong,
    borderBottomWidth: 1,
    borderTopWidth: 1,
    height: ROW_HEIGHT,
    left: 0,
    position: 'absolute',
    right: 0,
    top: ROW_HEIGHT,
  },
});
