import AsyncStorage from '@react-native-async-storage/async-storage';
import { memo, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { ease, SquatScene, useDemoProgress } from './VideoIllustration';

const dismissedKey = 'training.video.trimHintDismissed.v1';

export function useTrimHint(ready: boolean, durationSeconds: number) {
  const [allowed, setAllowed] = useState(false);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(dismissedKey).catch(() => null).then(value => {
      if (live) setAllowed(value !== 'true');
    });
    return () => { live = false; };
  }, []);
  const dismiss = () => {
    setAllowed(false);
    void AsyncStorage.setItem(dismissedKey, 'true').catch(() => undefined);
  };
  return {
    visible: ready && allowed && !closed && durationSeconds > 60,
    close: () => setClosed(true),
    reset: () => setClosed(false),
    dismiss,
  };
}

const Filmstrip = memo(function Filmstrip() {
  const c = useColors();
  // Fractional frame widths leave hairline gaps. Match the scene behind them.
  return <View style={{ flexDirection: 'row', flex: 1, backgroundColor: c.videoStageFill }}>
    {[-120, -95, -60, 0, 1, 0.2, 1, 0, 70, 120].map((pose, i) =>
      <View key={i} style={{ flex: 1, overflow: 'hidden' }}>
        <SquatScene thumbnail waitingX={Math.abs(pose) > 1 ? pose : 0} depth={Math.abs(pose) > 1 ? 0 : pose} />
      </View>)}
  </View>;
});

function TrimDemo() {
  const c = useColors();
  const p = useDemoProgress(true, 5200);
  const reset = ease(p, 0.94, 1);
  const left = 0.3 * (ease(p, 0.14, 0.36) - reset);
  const right = 0.2 * (ease(p, 0.44, 0.64) - reset);
  const seconds = Math.round(72 * (1 - left - right));
  const selected = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden pointerEvents="none">
    <View style={{ height: 72, marginHorizontal: 11 }}>
      <Filmstrip />
      <View style={[styles.shade, { left: 0, width: `${100 * left}%`, backgroundColor: c.chatImageBackground }]} />
      <View style={[styles.shade, { right: 0, width: `${100 * right}%`, backgroundColor: c.chatImageBackground }]} />
      <View style={[StyleSheet.absoluteFill, { left: `${100 * left}%`, right: `${100 * right}%`, borderWidth: 3, borderColor: c.gold500 }]}>
        {(['left', 'right'] as const).map(side =>
          <View key={side} style={[styles.handle, { [side]: -14, backgroundColor: c.gold500 }]}>
            <View style={{ width: 2.5, height: 26, backgroundColor: c.inkOnCTAFill, opacity: 0.8 }} />
            <View style={[styles.finger, { borderColor: c.inkOnCTAFill, opacity: side === 'left'
              ? ease(p, 0.06, 0.12) - ease(p, 0.38, 0.42) : ease(p, 0.38, 0.43) - ease(p, 0.68, 0.72) }]}>
              <View style={{ flex: 1, backgroundColor: c.inkOnCTAFill, opacity: 0.55 }} />
            </View>
          </View>)}
      </View>
    </View>
    <View style={styles.count}>
      <Text maxFontSizeMultiplier={1.4} style={{ ...font.mono(26, 'medium'), color: c.completedVideoIcon, textDecorationLine: 'line-through' }}>1:12</Text>
      <Text maxFontSizeMultiplier={1.4} style={{ ...font.body(20), color: c.textMuted }}>→</Text>
      <Text maxFontSizeMultiplier={1.4} style={{ ...font.mono(26, 'bold'), color: c.goldText }}>{selected}</Text>
    </View>
  </View>;
}

export function TrimHint({ close, dismiss }: Pick<ReturnType<typeof useTrimHint>, 'close' | 'dismiss'>) {
  const c = useColors();
  return <View style={[StyleSheet.absoluteFill, styles.overlay]}>
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.chatImageBackground, opacity: 0.45 }]} />
    <View style={[styles.card, { backgroundColor: c.surfaceCard }]}>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 18 }}>
        <Text accessibilityRole="header" style={{ ...font.body(18, 'bold'), textAlign: 'center', color: c.textPrimary, marginBottom: 14 }}>{t('training.trimHint.title')}</Text>
        <TrimDemo />
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingBottom: 16 }}>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={t('training.trimHint.never')} onPress={dismiss}
          style={[styles.button, { borderWidth: 1.5, borderColor: c.textGhost }]}>
          <Text style={{ ...font.body(16, 'semibold'), color: c.textPrimary, textAlign: 'center' }}>{t('training.trimHint.never')}</Text>
        </FeedbackPressable>
        <FeedbackPressable accessibilityRole="button" accessibilityLabel={t('updates.ok')} onPress={close}
          style={[styles.button, { backgroundColor: c.ctaBackground }]}>
          <Text style={{ ...font.body(16, 'bold'), color: c.ctaText, textAlign: 'center' }}>{t('updates.ok')}</Text>
        </FeedbackPressable>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  overlay: { alignItems: 'center', justifyContent: 'center', padding: 4 },
  card: { width: '100%', maxWidth: 318, maxHeight: '100%', borderRadius: radius.modal, overflow: 'hidden', elevation: 12 },
  button: { flex: 1, minHeight: 48, paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.pill, justifyContent: 'center' },
  shade: { position: 'absolute', top: 0, bottom: 0, opacity: 0.62 },
  count: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 12, marginBottom: 14 },
  handle: { position: 'absolute', top: -3, bottom: -3, width: 22, borderRadius: radius.inset, alignItems: 'center', justifyContent: 'center' },
  finger: { position: 'absolute', top: 37, width: 30, height: 30, borderRadius: radius.pill, borderWidth: 2, overflow: 'hidden' },
});
