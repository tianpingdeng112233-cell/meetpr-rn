import { coachFeedback } from '@/navigation/student-feedback';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { storageQueue } from './set-sync/queue';

export type AddedSetSwipeOffer = { studentId: string; dayKey: string; rowId: string; saved: Promise<boolean>; dismiss: () => void };
const width = 72;

export function AddedSetSwipeRow({ children, enabled, rowId, offer, onRemove }: {
  children: ReactNode; enabled: boolean; rowId: string; offer: AddedSetSwipeOffer | null;
  onRemove: () => void;
}) {
  const colors = useColors();
  const [offset] = useState(() => new Animated.Value(0));
  const [mode, setMode] = useState<'motion' | 'text' | null>(null);

  useLayoutEffect(() => {
    if (!offer) return;
    let current = true;
    let closeTimer: ReturnType<typeof setTimeout> | undefined;
    let animation: Animated.CompositeAnimation | undefined;
    const cancel = () => { current = false; offer.dismiss(); };
    const key = `training.added-set-swipe-hint.${offer.studentId}`;
    const start = setTimeout(() => {
      void storageQueue(AsyncStorage, key).enqueue(async () => {
        if (!current || !await offer.saved) return false;
        const [seen, reduced, reader] = await Promise.all([
          AsyncStorage.getItem(key), AccessibilityInfo.isReduceMotionEnabled(), AccessibilityInfo.isScreenReaderEnabled(),
        ]);
        if (!current || seen === 'true' || !coachFeedback.visible()) return false;
        if (reader || reduced) {
          setMode('text');
          if (reader) coachFeedback.announce(t('training.swipeHint.announcement'));
          closeTimer = setTimeout(cancel, 2000);
        } else {
          setMode('motion');
          animation = Animated.sequence([
            Animated.timing(offset, { toValue: -width, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.delay(900),
            Animated.timing(offset, { toValue: 0, duration: 200, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
          ]);
          animation.start(({ finished }) => { if (finished && current) cancel(); });
        }
        await AsyncStorage.setItem(key, 'true');
        return true;
      }).then(shown => { if (!shown && current) cancel(); }).catch(() => { if (current) cancel(); });
    }, 220);
    const subscriptions = [
      AccessibilityInfo.addEventListener('reduceMotionChanged', cancel),
      AccessibilityInfo.addEventListener('screenReaderChanged', cancel),
    ];
    return () => {
      current = false;
      clearTimeout(start);
      clearTimeout(closeTimer);
      animation?.stop();
      offset.setValue(0);
      setMode(null);
      subscriptions.forEach(subscription => subscription.remove());
    };
  }, [offer, offset]);

  const actionStyle = { width, minHeight: 44, justifyContent: 'center' as const, alignItems: 'center' as const, backgroundColor: colors.dangerFill };
  const actionLabel = <Text style={{ ...font.body(13, 'semibold'), color: colors.inkOnCTAFill }}>{t('student.added.deleteAction')}</Text>;
  return <View style={{ overflow: 'hidden' }}>
    {mode === 'motion' && <View pointerEvents="none" importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { alignItems: 'flex-end' }]}><View style={[actionStyle, { flex: 1 }]}>{actionLabel}</View></View>}
    <Animated.View style={{ backgroundColor: colors.surfaceCard, transform: [{ translateX: offset }] }}>
      {enabled ? <ReanimatedSwipeable testID={`all-day-swipe-${rowId}`} overshootLeft={false} overshootRight={false}
        renderRightActions={(_progress, _translation, swipeable) => mode ? null : <Pressable accessibilityRole="button" accessibilityLabel={t('student.added.removeSet')}
          onPress={() => { swipeable.close(); onRemove(); }} style={actionStyle}>{actionLabel}</Pressable>}>{children}</ReanimatedSwipeable> : children}
    </Animated.View>
    {mode === 'text' && <Text importantForAccessibility="no" style={{ ...font.body(12), color: colors.textSecondary, paddingHorizontal: 8 }}>{t('training.swipeHint.text')}</Text>}
  </View>;
}
