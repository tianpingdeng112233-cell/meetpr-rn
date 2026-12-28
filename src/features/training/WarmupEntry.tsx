import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useRef, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { font, radius, Screen, spacing, useColors, useTheme } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import { getLocale, t } from '@/i18n';
import { FinishWorkoutButton } from './FinishWorkoutButton';
import type { PreTrainingWarmup } from './pre-training-warmup';

// The prototype's apricot and completed variants sit on the regular training surfaces.
const tones = {
  light: {
    base: '#F9EFE6', line: '#E0C9B5', ink: '#54290F', fire: '#BE8258', arrow: '#944A1C', badge: '#F1DFD1', number: '#8A4A17',
    done: '#E9F3ED', doneLine: '#B5D5C1', doneInk: '#14532D', doneBadge: '#D5E8DC', doneNumber: '#166534',
  },
  dark: {
    base: '#231A10', line: '#4A3820', ink: '#FFE3BC', fire: '#F5A623', arrow: '#F5A623', badge: '#3A2A14', number: '#FFD98A',
    done: '#14211A', doneLine: '#2F4A39', doneInk: '#BFE3CC', doneBadge: '#1F3428', doneNumber: '#9BD0AF',
  },
};

function Check() {
  const colors = useColors();
  return <View importantForAccessibility="no-hide-descendants" style={[styles.check, { backgroundColor: colors.success }]}>
    <MaterialCommunityIcons name="check" size={15} color={colors.inkOnCTAFill} />
  </View>;
}

function WarmupPage({ warmup, onClose, onFinish }: {
  warmup: PreTrainingWarmup; onClose: () => void; onFinish: () => void;
}) {
  const { colors, scheme } = useTheme();
  const tone = tones[scheme];
  return <Modal visible testID="pre-training-warmup" animationType={useReducedMotion() ? 'none' : 'fade'} onRequestClose={onClose}>
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('student.quickLog22.back')} onPress={onClose} style={styles.back}>
        <MaterialCommunityIcons name="chevron-left" size={25} color={colors.textPrimary} />
      </Pressable>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.list}>
        <Text accessibilityRole="header" style={{ ...font.display(32), color: colors.textPrimary, marginHorizontal: 4 }}>
          {t('training.preWarmup.title')}
        </Text>
        <Text style={{ ...font.body(15), lineHeight: 24, color: colors.textSecondary, marginHorizontal: 4, marginTop: 9 }}>
          {t('training.preWarmup.intro')}
        </Text>
        {warmup.sections.map(section => <View key={section.exercises[0].number} style={{ marginTop: spacing.lg, gap: spacing.sm }}>
          <Text accessibilityRole="header" style={{ ...font.body(14, 'semibold'), color: colors.textSecondary, marginHorizontal: 4 }}>
            {section.title}
          </Text>
          {section.exercises.map(({ number, name, detail }) =>
            <View key={number} accessible accessibilityLabel={[number, name, detail].filter(Boolean).join(getLocale() === 'en' ? ', ' : '，')}
              style={[styles.card, { backgroundColor: colors.surfaceCard, boxShadow: scheme === 'light' ? [
                { offsetX: 0, offsetY: 1, blurRadius: 2, color: colors.cardShadow },
                { offsetX: 0, offsetY: 4, blurRadius: 14, spreadDistance: -8, color: colors.ctaFill + '2E' },
              ] : undefined }]}>
              <View importantForAccessibility="no-hide-descendants" style={[styles.number, { backgroundColor: tone.badge }]}>
                <Text maxFontSizeMultiplier={1.4} style={{ ...font.mono(13, 'semibold'), color: tone.number }}>{number}</Text>
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ ...font.body(17, 'semibold'), lineHeight: 23, color: colors.textPrimary }}>{name}</Text>
                {detail ? <Text style={{ ...font.body(14), lineHeight: 20, color: colors.textSecondary }}>{detail}</Text> : null}
              </View>
            </View>)}
        </View>)}
      </ScrollView>
      <View style={[styles.dock, { borderTopColor: colors.borderDefault }]}>
        {warmup.done ? <View accessible accessibilityLabel={t('training.preWarmup.done')}
          style={[styles.done, { backgroundColor: colors.successTint }]}>
          <Check />
          <Text style={{ ...font.body(15, 'semibold'), flexShrink: 1, color: colors.textPrimary }}>
            {t('training.preWarmup.done')}
          </Text>
        </View> : <FinishWorkoutButton label={t('training.preWarmup.finish')} onComplete={onFinish} />}
      </View>
    </Screen>
  </Modal>;
}

export function WarmupEntry({ warmup, open, onOpen, onClose, onComplete }: {
  warmup: PreTrainingWarmup; open: boolean; onOpen: () => void; onClose: () => void; onComplete: () => Promise<void>;
}) {
  const { colors, scheme } = useTheme();
  const tone = tones[scheme];
  const reduced = useReducedMotion();
  const finishing = useRef(false);
  const [progress] = useState(() => new Animated.Value(1));
  const { done } = warmup;
  const title = t('training.preWarmup.title');
  const count = t('training.preWarmup.count', [warmup.count]);
  const finish = async () => {
    if (finishing.current || done) return;
    finishing.current = true;
    try {
      await onComplete();
      onClose();
      if (!reduced) {
        progress.setValue(0);
        Animated.timing(progress, {
          toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: false,
        }).start();
      }
    } catch {
      // The local write failed. Leave the action available without claiming it was saved.
    } finally { finishing.current = false; }
  };
  const transition = (start: string, end: string) => !done ? start : reduced ? end :
    progress.interpolate({ inputRange: [0, 1], outputRange: [start, end] });
  return <>
    <Pressable testID="pre-warmup-entry" accessibilityRole="button" onPress={onOpen}
      accessibilityLabel={t(done ? 'training.preWarmup.completedEntry' : 'training.preWarmup.entry', [title, count])}
      style={{ marginTop: 3, marginBottom: 1, borderRadius: radius.pill }}>
      <Animated.View importantForAccessibility="no-hide-descendants" style={[styles.pill, {
        backgroundColor: transition(tone.base, tone.done), borderColor: transition(tone.line, tone.doneLine),
        boxShadow: done ? undefined : [{ offsetX: 0, offsetY: 2, blurRadius: 5, color: 'rgba(74,38,15,0.09)' }],
      }]}>
        {done ? <Animated.View style={reduced ? undefined : {
          opacity: progress, transform: [{ scale: progress.interpolate({ inputRange: [0, 0.8, 1], outputRange: [0.3, 1.15, 1] }) }],
        }}><Check /></Animated.View> :
          <Svg width={20} height={20} viewBox="0 0 24 24" stroke={tone.fire} strokeWidth={2} fill="none" strokeLinejoin="round">
            <Path d="M12 2.4c.5 3.7 6.8 6 6.8 12.1a6.8 6.8 0 0 1-13.6 0c0-2.5 1.1-4.3 2.5-5.7.3 1.5.9 2.4 1.8 2.8C9.3 8.3 10 4.9 12 2.4z" />
            <Path d="M12 21.3c-1.7 0-2.9-1.2-2.9-2.8 0-1.7 1.5-2.5 2.1-4.2 1.6 1 3.7 2.2 3.7 4.2 0 1.6-1.2 2.8-2.9 2.8z" />
          </Svg>}
        <Text style={{ ...font.body(17, 'bold'), flexShrink: 1, color: done ? tone.doneInk : tone.ink }}>{title}</Text>
        <View style={[styles.badge, { backgroundColor: done ? tone.doneBadge : tone.badge }]}>
          <Text style={{ ...font.body(13, 'semibold'), color: done ? tone.doneNumber : tone.number }}>{count}</Text>
        </View>
        <View style={{ marginLeft: 'auto' }}>
          <MaterialCommunityIcons name="chevron-right" size={20} color={done ? colors.success : tone.arrow} />
        </View>
      </Animated.View>
    </Pressable>
    {open && <WarmupPage warmup={warmup} onClose={onClose} onFinish={() => void finish()} />}
  </>;
}

const styles = StyleSheet.create({
  pill: { minHeight: 52, paddingHorizontal: 18, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', gap: 9 },
  badge: { borderRadius: radius.pill, paddingHorizontal: 8, minHeight: 21, justifyContent: 'center', flexShrink: 1 },
  check: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  back: { marginTop: 8, marginLeft: 8, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  list: { paddingTop: 2, paddingHorizontal: spacing.base, paddingBottom: spacing.lg },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, borderRadius: 14,
    paddingLeft: 14, paddingRight: 16, paddingVertical: 11 },
  number: { minWidth: 30, minHeight: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  dock: { paddingHorizontal: 18, paddingVertical: 11, borderTopWidth: StyleSheet.hairlineWidth },
  done: { flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center',
    minHeight: spacing.completionControlHeight, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 6 },
});
