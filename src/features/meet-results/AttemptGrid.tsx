import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { NumberPadDigits } from '@/design/NumberPad';
import { lifts, type Attempt } from '@/api/domains/meet-results';
import { t } from '@/i18n';
import { bestAttempt, isGood, validLift } from './scoring';
import { Copy, kg, Pill, row } from './ui';

export function nineAttempts(existing: readonly Attempt[] = []): Attempt[] {
  return lifts.flatMap(lift => ([1, 2, 3] as const).map(no => {
    const found = existing.find(item => item.lift === lift && item.attempt_no === no);
    return { lift, attempt_no: no, weight_kg: found?.weight_kg ?? null,
      lights: found?.lights ?? (found?.good === false ? 'rrr' : 'www'),
      good: found?.good ?? (found?.lights ? isGood(found, true) : true) };
  }));
}

function Light({ white, size }: { white: boolean; size: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: white ? 1.5 : 0,
    backgroundColor: white ? '#FFFFFF' : '#F04438', borderColor: '#8A919C', elevation: white ? 2 : 0 }} />;
}

export function AttemptGrid({ attempts, lights, onPick }: {
  attempts: readonly Attempt[]; lights: boolean; onPick?: (index: number) => void;
}) {
  const c = useColors();
  return <View style={{ gap: 6 }}>
    <View style={row}><View style={{ width: 48 }} />{([1, 2, 3] as const).map(no =>
      <Copy key={no} muted size={11} style={{ flex: 1, textAlign: 'center' }}>{t(`meet.attempt${no}`)}</Copy>)}</View>
    {lifts.map((lift, i) => {
      const group = attempts.filter(item => item.lift === lift);
      const best = bestAttempt(group, lights);
      return <View key={lift} style={row}><Copy size={12} bold style={{ width: 48 }}>{t(`meet.${lift}`)}</Copy>
        {group.map((attempt, j) => {
          const good = isGood(attempt, lights);
          const failed = !!attempt.weight_kg && !good;
          const winner = good && Number(attempt.weight_kg) === best;
          const lamps = attempt.weight_kg === null ? [null, null, null] : Array.from(attempt.lights ?? '');
          const content = <><Copy bold mono size={16} muted={failed} gold={winner}
            style={{ textDecorationLine: failed ? 'line-through' : 'none' }}>{kg(attempt.weight_kg)}</Copy>
            {lights && lamps.length > 0 && <View style={{ flexDirection: 'row', gap: 4 }}>
              {lamps.map((lamp, k) => lamp === null
                ? <View key={k} testID="empty-referee-light" style={{ width: 9, height: 9, borderRadius: 5, borderWidth: 1, borderColor: c.textMuted }} />
                : <Light key={k} white={lamp === 'w'} size={9} />)}
            </View>}</>;
          const style = { flex: 1, minHeight: 50, borderRadius: 10, gap: 4, alignItems: 'center' as const, justifyContent: 'center' as const,
            backgroundColor: winner ? c.goldSoft : c.surfaceCard, borderWidth: 1, borderColor: winner ? c.gold500 : c.borderSubtle };
          return onPick ? <Pressable key={j} accessibilityRole="button"
            accessibilityLabel={[t(`meet.${lift}`), t(`meet.attempt${attempt.attempt_no}`), kg(attempt.weight_kg), attempt.weight_kg && t(good ? 'meet.good' : 'meet.failed')].filter(Boolean).join(' ')}
            onPress={() => onPick(i * 3 + j)} style={style}>{content}</Pressable> : <View key={j} style={style}>{content}</View>;
        })}
      </View>;
    })}
  </View>;
}

export function AttemptPanel({ attempt, next, lights, onClose, onAccept }: {
  attempt: Attempt; next?: Attempt; lights: boolean; onClose: () => void; onAccept: (attempt: Attempt, advance: boolean) => void;
}) {
  const c = useColors();
  const [value, setValue] = useState(attempt.weight_kg === null ? '' : kg(attempt.weight_kg));
  const [pristine, setPristine] = useState(true);
  const [lamps, setLamps] = useState(attempt.lights ?? 'www');
  const [good, setGood] = useState(attempt.good ?? true);
  const valid = value === '' || validLift(value);
  const label = (a: Attempt) => t(`meet.${a.lift}`) + ' · ' + t(`meet.attempt${a.attempt_no}`);
  const accept = (advance: boolean) => {
    if (valid) onAccept({ ...attempt, weight_kg: value || null, lights: lamps, good }, advance);
  };
  return <Modal transparent animationType="none" onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: c.numberPadScrim }}>
      <Pressable feedback="none" accessibilityLabel={t('meet.close')} onPress={onClose} style={StyleSheet.absoluteFill} />
      <SafeAreaView edges={['bottom']} style={{ maxHeight: '94%', backgroundColor: c.surfaceCard, borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
        <ScrollView keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 14, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16 }}>
          <View style={{ width: 40, height: 5, alignSelf: 'center', borderRadius: 3, backgroundColor: c.borderStrong }} />
          <View style={row}><Copy bold size={19} style={{ flex: 1 }}>{label(attempt)}</Copy>
            <Pressable accessibilityRole="button" accessibilityLabel={t('meet.close')} hitSlop={8} onPress={onClose}><MaterialCommunityIcons name="close" size={24} color={c.textSecondary} /></Pressable></View>
          <View style={{ gap: 6 }}><Copy muted size={13}>{t('meet.weight')}</Copy>
            <TextInput autoFocus showSoftInputOnFocus={false} contextMenuHidden accessibilityLabel={t('meet.weight')}
              value={value} selection={{ start: value.length, end: value.length }} selectionColor={c.gold500}
              onChangeText={text => { setPristine(false); setValue(text); }}
              style={{ height: 60, paddingHorizontal: 16, borderWidth: 2, borderColor: c.gold500, color: c.textPrimary, borderRadius: 14, ...font.mono(30, 'bold') }} /></View>
          {!valid && <Copy size={12} style={{ color: c.danger }}>{t('meet.weightRule')}</Copy>}
          <View style={{ gap: 6 }}>
            {lights && <Copy muted size={13}>{t('meet.lights')}</Copy>}
            <View style={[row, lights && { padding: 10, borderRadius: 16, backgroundColor: c.bgInset }]}>
            {lights ? <>
              {(['left', 'center', 'right'] as const).map((side, i) => <Pressable key={side} accessibilityRole="button"
                accessibilityLabel={t(`meet.${side}`) + ' ' + t(lamps[i] === 'w' ? 'meet.white' : 'meet.red')}
                onPress={() => setLamps(previous => [...previous].map((v, j) => i === j ? v === 'w' ? 'r' : 'w' : v).join(''))}
                style={{ alignItems: 'center', flex: 1, gap: 6 }}><Light white={lamps[i] === 'w'} size={48} /><Copy muted size={12}>{t(`meet.${side}`)}</Copy></Pressable>)}</> :
              <><Pill label={t('meet.good')} selected={good} onPress={() => setGood(true)} /><Pill label={t('meet.failed')} selected={!good} onPress={() => setGood(false)} /></>}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, borderTopWidth: 1, borderColor: c.borderSubtle, paddingTop: 12 }}>
            <NumberPadDigits field="weight" text={value} pristine={pristine} enter={text => { setPristine(false); setValue(text); }} />
            <View style={{ flex: 1.25, gap: 8 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('meet.next')} disabled={!valid || !next} onPress={() => accept(true)}
                style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: c.surfaceRaised, borderRadius: 12 }}>
                <Copy bold size={13}>{t('meet.next')}</Copy>{next && <Copy size={10} muted style={{ textAlign: 'center' }}>{label(next)}</Copy>}</Pressable>
              <Pressable accessibilityRole="button" disabled={!valid} onPress={() => accept(false)}
                style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: c.ctaBackground, borderRadius: 12 }}>
                <Copy bold style={{ color: c.ctaText }}>{t('meet.done')}</Copy></Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}
