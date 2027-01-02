import { type ReactNode, forwardRef, useImperativeHandle, useRef, useState } from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { StyleSheet, Text, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';

import { t } from '@/i18n';
import { GradientFill } from './GradientFill';
import { accessoryValue, appendAccessory, append, snapped, type NumberPadField } from './number-pad';
import { useColors } from './theme';
import { font, radius, spacing } from './tokens';

type NumberPadProps = {
  header?: (text: string) => ReactNode;
  commitTestID?: string;
  disabled?: boolean;
  field: NumberPadField;
  initialValue: string;
  minimumWeight?: number;
  allowEmptyReps?: boolean;
  compactKeys?: boolean;
  contextText?: string;
  syncTitle?: string;
  nextTitle?: string;
  commitTitle?: string;
  unit?: 'kg' | 'lb';
  onPanelLayout?: (top: number, height: number) => void;
  onSync?: (value: number) => void;
  onCancel: () => void;
  /** Training entry keeps a live preview and commits valid, edited values on dismissal. */
  onChangeText?: (text: string) => void;
  onDismiss?: (value: number | undefined) => void;
} & ({
  layout: 'allDay';
  fitKeyLabels?: boolean;
  mode: 'accessory';
  onNext?: never;
  onCommit: () => void;
  onAddSet: () => void;
  addSetDisabled: boolean;
  onFill: (direction: 'up' | 'down') => void;
  onPickEffort: (text: string) => void;
  effortText: string;
  exerciseName: string;
  effortKind: 'rpe' | 'rir';
} | {
  layout?: 'bodyWeight';
  mode?: 'main';
  onNext?: (value: number) => void;
  onCommit: (value: number) => void;
} | {
  layout?: 'bodyWeight';
  mode: 'accessory';
  onNext?: (value: number | null) => void;
  onCommit: (value: number | null) => void;
});

const singleLineKey = { numberOfLines: 1, adjustsFontSizeToFit: true };

export function NumberPadDigits({ field, text, pristine, enter, fitKeyLabels, keyHeight = 52 }: {
  keyHeight?: number;
  fitKeyLabels?: boolean;
  field: NumberPadField; text: string; pristine: boolean; enter: (next: string) => void;
}) {
  const colors = useColors();
  return <View style={{ flex: 3, gap: 8 }}>{[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', '⌫']].map((row, index) =>
    <View key={index} style={{ flexDirection: 'row', gap: 8 }}>{row.map(ch => {
      const disabled = ch === '.' && (field === 'reps' || field === 'rir');
      return <Pressable key={ch} accessibilityRole="button" accessibilityLabel={ch === '⌫' ? t('designSystem.numberPad.backspace') : ch === '.' ? t('designSystem.numberPad.decimalPoint') : ch}
        disabled={disabled} accessibilityState={{ disabled }} onPress={() => enter(ch === '⌫' ? text.slice(0, -1) : appendAccessory(pristine ? '' : text, ch, field))}
        style={{ flex: 1, height: keyHeight, borderRadius: radius.control, backgroundColor: colors.surfaceKey, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.25 : 1 }}>
        <Text {...(fitKeyLabels && singleLineKey)} style={{ ...font.mono(21, 'bold'), color: colors.textPrimary }}>{ch}</Text>
      </Pressable>;
    })}</View>)}
  </View>;
}

export type NumberPadHandle = { dismiss: () => void };

export const NumberPad = forwardRef<NumberPadHandle, NumberPadProps>(function NumberPad(props, ref) {
  const { field, initialValue, minimumWeight = 20, contextText, syncTitle, nextTitle, commitTitle, unit = 'kg', onPanelLayout, onSync, onNext, onCancel, onCommit } = props;
  const accessory = props.mode === 'accessory';
  const panel = useRef<View>(null);
  const colors = useColors();
  const [text, setText] = useState(accessory || props.onDismiss || props.layout === 'bodyWeight' ? initialValue : '');
  const [pristine, setPristine] = useState(true);
  const emptyReps = props.allowEmptyReps && field === 'reps' && (!text || text === '0');
  const cleared = emptyReps && !pristine;
  const invalid = accessory && !emptyReps && accessoryValue(text, field) === undefined;
  const resolvedValue = () => emptyReps && (!pristine || !initialValue) ? 0 : snapped(text && Number.isFinite(Number(text)) ? Number(text) : Number(initialValue), field, minimumWeight);
  const dismiss = () => {
    if (!props.onDismiss) { onCancel(); return; }
    const value = accessory ? accessoryValue(text, field) : text && Number.isFinite(Number(text)) ? Number(text) : undefined;
    props.onDismiss(cleared ? 0 : !pristine && value != null ? accessory ? value : snapped(value, field, minimumWeight) : undefined);
  };
  useImperativeHandle(ref, () => ({ dismiss }));
  const confirm = () => {
    if (cleared) {
      if (props.mode === 'accessory') (props.onNext ?? props.onCommit)(0);
      else onCommit(0);
      return;
    }
    if (props.mode === 'accessory') {
      const value = accessoryValue(text, field);
      if (value !== undefined) (props.onNext ?? props.onCommit)(value);
      return;
    }
    if (!text || !Number.isFinite(Number(text))) onCancel();
    else onCommit(snapped(Number(text), field, minimumWeight));
  };
  if (props.layout === 'allDay') {
    const effortKind = props.effortKind.toUpperCase();
    const pick = (value: number) => {
      if (field === 'rpe' || field === 'rir') {
        setText(String(value));
        setPristine(true);
        props.onChangeText?.(String(value));
      } else {
        props.onPickEffort(String(value));
      }
    };
    const keyHeight = props.compactKeys ? 48 : 52;
    const enter = (next: string) => {
      if (props.allowEmptyReps && field === 'reps' && next.length > 2) return;
      setText(next);
      setPristine(false);
      props.onChangeText?.(next);
    };
    // Two lines share the fixed 52dp fill key. Leave existing callers' typography untouched.
    const keyLabel = props.fitKeyLabels && { ...singleLineKey, maxFontSizeMultiplier: 1.5 };
    const functionKey = (label: string, onPress: () => void, subtitle?: string, disabled = false) =>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
        style={{ height: keyHeight, borderRadius: radius.control, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
        <Text {...keyLabel} style={{ ...font.body(12, 'semibold'), color: colors.textPrimary }}>{subtitle ? t('training.pad.fill') : label}</Text>
        {subtitle ? <Text {...keyLabel} style={{ ...font.body(10), color: colors.textSecondary }}>{subtitle}</Text> : null}
      </Pressable>;
    return <View pointerEvents="box-none">
      <View style={{ flexDirection: 'row', paddingRight: 16 }}>
        <Pressable accessible={false} feedback="none" onPress={dismiss} style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('training.pad.hide')} onPress={dismiss}
          style={{ width: 48, height: 44, borderRadius: 12, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
          <MaterialCommunityIcons name="keyboard-close" size={24} color={colors.textSecondary} />
        </Pressable>
      </View>
      <View ref={panel} onLayout={onPanelLayout ? () => panel.current?.measureInWindow((_x, top, _width, height) => onPanelLayout(top, height)) : undefined}
        style={{ padding: 16, paddingBottom: 22, gap: 12, backgroundColor: colors.surfaceCard, borderTopLeftRadius: radius.modal, borderTopRightRadius: radius.modal }}>
        {props.header ? props.header(text) : <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Text style={{ ...font.body(14, 'semibold'), color: colors.textPrimary, marginRight: 'auto', paddingRight: 16 }}>{effortKind}</Text>
          <Text numberOfLines={1} ellipsizeMode="tail" style={{ ...font.body(12), color: colors.textSecondary, flexShrink: 1 }}>{props.exerciseName}</Text>
          <Text numberOfLines={1} style={{ ...font.body(12), color: colors.textSecondary, flexShrink: 0 }}>{contextText}</Text>
        </View>}
        <View style={{ flexDirection: 'row', gap: 3 }}>
          {(props.effortKind === 'rir' ? [0, 1, 2, 3, 4, 5] : [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]).map(value => {
            const selected = !!props.effortText && Number(props.effortText) === value;
            return <Pressable key={value} testID={`effort-preset-${value}`} accessibilityRole="button" accessibilityLabel={`${effortKind} ${value}`}
              accessibilityState={{ selected }} onPress={() => pick(value)}
              style={{ flex: 1, height: props.compactKeys ? 42 : 44, borderRadius: radius.control, backgroundColor: selected ? colors.gold500 : colors.surfaceKey, alignItems: 'center', justifyContent: 'center' }}>
              <Text {...(props.fitKeyLabels && singleLineKey)} style={{ ...font.mono(12), color: selected ? colors.inkOnGold : colors.textPrimary }}>{value}</Text>
            </Pressable>;
          })}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <NumberPadDigits keyHeight={keyHeight} fitKeyLabels={props.fitKeyLabels} field={field} text={text} pristine={pristine} enter={enter} />
          <View style={{ flex: 1, gap: 8 }}>
            {functionKey(t('training.pad.addSet'), props.onAddSet, undefined, props.addSetDisabled)}
            {functionKey(t('training.pad.fillUp'), () => props.onFill('up'), t('training.pad.up'))}
            {functionKey(t('training.pad.fillDown'), () => props.onFill('down'), t('training.pad.down'))}
            <Pressable accessibilityRole="button" testID={props.commitTestID} accessibilityLabel={commitTitle} onPress={props.onCommit}
              style={{ height: keyHeight, borderRadius: radius.control, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }}>
              <Text {...(props.fitKeyLabels && singleLineKey)} style={{ ...font.body(14, 'semibold'), color: colors.inkOnCTAFill }}>{`✓ ${commitTitle}`}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>;
  }
  if (props.layout === 'bodyWeight') {
    const bodyWeight = props.layout === 'bodyWeight';
    const key = (ch: string, flex = 1) => <Pressable key={ch} accessibilityRole="button" accessibilityLabel={ch === '⌫' ? t('designSystem.numberPad.backspace') : ch === '.' ? t('designSystem.numberPad.decimalPoint') : ch}
      disabled={props.disabled || (ch === '.' && (field === 'reps' || field === 'rir'))} onPress={() => {
        const next = ch === '⌫' ? text.slice(0, -1) : appendAccessory(pristine ? '' : text, ch, field);
        if (bodyWeight && !/^\d{0,3}(?:\.\d?)?$/.test(next)) return;
        setText(next); setPristine(false); props.onChangeText?.(next);
      }} style={{ flex, height: 52, backgroundColor: colors.surfaceKey, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' }}><Text style={{ ...font.mono(21, 'bold'), color: colors.textPrimary }}>{ch}</Text></Pressable>;
    return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', zIndex: 100 }]}>

      <View ref={panel} onLayout={onPanelLayout ? () => panel.current?.measureInWindow((_x, top, _width, height) => onPanelLayout(top, height)) : undefined} style={{ padding: 16, paddingBottom: 22, gap: 12, backgroundColor: colors.surfaceCard, borderTopLeftRadius: radius.modal, borderTopRightRadius: radius.modal }}>
        {props.header?.(text)}
        {!bodyWeight ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Text style={{ ...font.body(12), color: colors.textSecondary, flex: 1 }}>{contextText}</Text>
          {onNext ? <Pressable accessibilityRole="button" accessibilityLabel={nextTitle} onPress={() => { const value = accessoryValue(text, field); if (value !== undefined && props.mode === 'accessory') props.onNext?.(value); }}><Text style={{ ...font.body(12), color: colors.goldText }}>{nextTitle}</Text></Pressable> : null}
        </View> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 3, gap: 8 }}>{[['1','2','3'],['4','5','6'],['7','8','9']].map((row, i) => <View key={i} style={{ flexDirection: 'row', gap: 8 }}>{row.map(ch => key(ch))}</View>)}<View style={{ flexDirection: 'row', gap: 8 }}>{key('.')}{key('0', bodyWeight ? 1 : 2)}{bodyWeight ? <Pressable accessibilityRole="button" accessibilityLabel={t('student.weightStrip.dismiss')} disabled={props.disabled} onPress={onCancel} style={{ flex: 1, height: 52, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surfaceKey, borderRadius: radius.control }}><Text style={{ ...font.body(12), color: colors.textSecondary }}>{t('student.weightStrip.dismiss')}</Text></Pressable> : null}</View></View>
          <View style={{ flex: 1, gap: 8 }}>{key('⌫', 0)}<Pressable accessibilityRole="button" accessibilityLabel={commitTitle} disabled={props.disabled || (bodyWeight ? !text || !(Number(text) > 0 && Number(text) < 500) : invalid)} onPress={bodyWeight ? () => onCommit(Number(text)) : dismiss} style={{ flex: 1, overflow: 'hidden', backgroundColor: colors.gold500, borderRadius: radius.control, justifyContent: 'center', alignItems: 'center' }}>{bodyWeight ? <GradientFill direction="vertical" stops={[{ color: colors.gold400, offset: 0 }, { color: colors.gold500, offset: 1 }]} /> : null}<Text style={{ ...font.body(16, 'bold'), color: colors.inkOnGold }}>{commitTitle}</Text></Pressable></View>
        </View>
      </View>
    </View>;
  }
  const keys = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', '⌫']];
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { zIndex: 100, justifyContent: 'flex-end' }]}>
      <Pressable feedback="none" accessibilityRole="button" accessibilityLabel={props.onDismiss ? t('training.numberPad.dismiss') : t('student.setEntrySheet.copy008')}
        onPress={dismiss} style={[StyleSheet.absoluteFill, { backgroundColor: colors.numberPadScrim }]} />
      <View ref={panel} onLayout={onPanelLayout ? () => panel.current?.measureInWindow((_x, top, _width, height) => onPanelLayout(top, height)) : undefined} style={{ backgroundColor: colors.surfaceCard, borderTopLeftRadius: radius.modal,
        borderTopRightRadius: radius.modal, borderTopColor: colors.borderDefault, borderTopWidth: 1,
        paddingHorizontal: spacing.space4, paddingTop: 14, paddingBottom: 22 }}>
        {!accessory && (contextText || onSync || onNext) ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={{ ...font.mono(12), color: colors.textMuted, flex: 1 }}>{contextText}</Text>
          {onSync ? <Pressable accessibilityRole="button" accessibilityLabel={syncTitle} onPress={() => onSync(resolvedValue())} style={({ pressed }) => ({ minHeight: 48, minWidth: 48, justifyContent: 'center', opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}><Text style={{ ...font.body(12, 'semibold'), color: colors.goldText }}>{syncTitle}</Text></Pressable> : null}
          {onNext ? <Pressable accessibilityRole="button" accessibilityLabel={nextTitle} onPress={() => onNext(resolvedValue())} style={({ pressed }) => ({ minHeight: 48, minWidth: 48, justifyContent: 'center', opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}><Text style={{ ...font.body(12, 'semibold'), color: colors.goldText }}>{nextTitle}</Text></Pressable> : null}
        </View> : null}
        <View style={{ flexDirection: 'row', alignItems: 'baseline' , paddingTop: 2, paddingHorizontal: 4, paddingBottom: 12 }}>
          <Text numberOfLines={accessory ? 1 : undefined} style={{ ...font.mono(12), letterSpacing: 0.72, color: colors.textMuted, flex: 1 }}>
            {accessory ? contextText : field === 'rir' ? 'RIR' : field === 'rpe' ? 'RPE' : t(field === 'weight' ? 'designSystem.numberPad.enterWeight' : 'designSystem.numberPad.enterReps')}
          </Text>
          <Text style={{ ...font.mono(30, 'bold'), color: text ? colors.textPrimary : colors.textFaint, textAlign: 'right', minWidth: 80 }}>
            {cleared ? '' : accessory ? text || '—' : text || initialValue}
          </Text>
          <Text style={{ ...font.mono(13, 'bold'), color: colors.textMuted, marginLeft: 5 }}>
            {field === 'weight' ? unit.toUpperCase() : field === 'rpe' || field === 'rir' ? '' : t('designSystem.repsUnit')}
          </Text>
        </View>
        <View style={{ gap: spacing.space2 }}>
          {keys.map((row, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: spacing.space2 }}>
              {row.map(ch => {
                const disabled = ch === '.' && (field === 'reps' || field === 'rir');
                return (
                  <Pressable haptic="selection" key={ch} accessibilityRole="button" disabled={disabled}
                    accessibilityLabel={ch === '.' ? t('designSystem.numberPad.decimalPoint') : ch === '⌫' ? t('designSystem.numberPad.backspace') : ch}
                    onPress={() => {
                      const next = ch === '⌫' ? text.slice(0, -1) : accessory ? appendAccessory(pristine ? '' : text, ch, field) : append(pristine ? '' : text, ch, field);
                      setText(next);
                      setPristine(false);
                      props.onChangeText?.(next);
                    }}
                    style={({ pressed }) => ({ flex: 1, height: 52, borderRadius: radius.control,
                      backgroundColor: colors.surfaceKey, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.25 : pressed ? 0.85 : 1, transform: [{ scale: pressed && !disabled ? 0.97 : 1 }] })}>
                    <Text style={{ ...font.mono(ch === '⌫' ? 19 : 21, 'bold'), color: colors.textPrimary }}>{ch}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.space2, marginTop: spacing.space2 }}>
          <Pressable accessibilityRole="button" onPress={dismiss}
            style={({ pressed }) => ({ flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
            <Text style={{ ...font.body(15, 'semibold'), color: colors.textSecondary }}>{t(props.onDismiss ? 'training.numberPad.dismiss' : 'designSystem.action.cancel')}</Text>
          </Pressable>
          <Pressable haptic="light" accessibilityRole="button" disabled={invalid} accessibilityState={{ disabled: invalid }} onPress={confirm}
            style={({ pressed }) => ({ flex: 2, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, overflow: 'hidden', backgroundColor: accessory ? colors.gold500 : undefined, opacity: invalid ? 0.4 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
            {!accessory ? <GradientFill direction="vertical" stops={[{ color: colors.gold400, offset: 0 }, { color: colors.gold500, offset: 1 }]} /> : null}
            <Text style={{ ...font.display(15), color: colors.ctaText }}>{accessory && onNext ? nextTitle : commitTitle ?? t('designSystem.action.confirm')}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
});
