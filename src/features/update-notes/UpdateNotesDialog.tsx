import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import { t } from '@/i18n';
import { Modal } from '@/navigation/student-visibility';
import type { UpdatePage } from './catalog';
import { demos } from './demos';

export function UpdateNotesDialog({ pages, finish, visible = true }: { pages: readonly UpdatePage[]; finish: () => void; visible?: boolean }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const screen = useWindowDimensions();
  const width = Math.min(334, screen.width - insets.left - insets.right - 24);
  const scale = (width - 40) / 393;
  const [index, setIndex] = useState(0);
  const scroll = useRef<ScrollView>(null);
  const count = pages.length;
  const last = index === count - 1;
  const action = t(last ? 'updates.ok' : 'updates.next');
  const offset = useSharedValue(0);
  const track = useAnimatedStyle(() => ({ transform: [{ translateX: offset.get() }] }));
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
    offset.set(withTiming(-width * index, { duration: reduced ? 0 : 340, easing: Easing.bezier(0.22, 0.8, 0.3, 1) }));
  }, [index, width, reduced, offset]);
  const swipe = Gesture.Pan()
    .withTestId('updates-swipe')
    .enabled(count > 1)
    .activeOffsetX([-10, 10])
    .failOffsetY([-14, 14])
    .onUpdate(({ translationX: x }) => {
      const edge = (index === 0 && x > 0) || (last && x < 0);
      offset.set(-width * index + (edge ? x / 4 : x));
    })
    .onFinalize(({ translationX: x }, success) => {
      const next = !success ? index : x < -50 && !last ? index + 1 : x > 50 && index > 0 ? index - 1 : index;
      if (next !== index) scheduleOnRN(setIndex, next);
      else offset.set(withTiming(-width * index, { duration: reduced ? 0 : 250 }));
    });
  // A date change can report a failure after the sheet opened. Keep the page while the notice is visible.
  if (!visible) return null;
  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={() => setIndex((i) => Math.max(0, i - 1))}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,.42)',
            alignItems: 'center',
            justifyContent: 'center',
            paddingTop: insets.top + 12,
            paddingBottom: insets.bottom + 12,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          }}
        >
          <View
            accessibilityViewIsModal
            style={{ width, maxHeight: '100%', backgroundColor: colors.surfaceCard, borderRadius: 24, overflow: 'hidden', paddingBottom: 20 }}
          >
            <ScrollView ref={scroll} style={{ flexGrow: 0, flexShrink: 1 }} showsVerticalScrollIndicator={false}>
              <Text style={{ ...font.body(13, 'semibold'), marginTop: 16, marginBottom: 8, color: colors.goldText, textAlign: 'center' }}>
                {t('updates.eye')}
              </Text>
              <GestureDetector gesture={swipe}>
                <Animated.View style={[{ flexDirection: 'row', width: width * count }, track]}>
                  {pages.map((page, i) => {
                    const Demo = demos[page.demo];
                    const current = i === index;
                    return (
                      <View
                        key={i}
                        accessible={current}
                        accessibilityLiveRegion={current ? 'polite' : 'none'}
                        accessibilityLabel={current ? t(page.title) + '\n' + t(page.description) : undefined}
                        importantForAccessibility={current ? 'yes' : 'no-hide-descendants'}
                        style={{ width, paddingHorizontal: 20 }}
                      >
                        <Text
                          style={{ ...font.body(17, 'bold'), lineHeight: 23, textAlign: 'center', color: colors.textPrimary, marginBottom: 12 }}
                        >
                          {t(page.title)}
                        </Text>
                        <View
                          pointerEvents="none"
                          importantForAccessibility="no-hide-descendants"
                          style={{
                            height: Math.ceil(450 * scale),
                            borderRadius: radius.card,
                            overflow: 'hidden',
                            backgroundColor: colors.bgBase,
                          }}
                        >
                          <View style={{ width: 393, height: 450, transformOrigin: 'top left', transform: [{ scale }] }}>
                            <Demo active={current} />
                          </View>
                          <View
                            style={[StyleSheet.absoluteFill, { borderRadius: radius.card, borderWidth: 1, borderColor: colors.borderDefault }]}
                          />
                        </View>
                        <Text style={{ ...font.body(15), lineHeight: 23.25, color: colors.textSecondary, textAlign: 'center', marginTop: 12 }}>
                          {t(page.description)}
                        </Text>
                      </View>
                    );
                  })}
                </Animated.View>
              </GestureDetector>
            </ScrollView>
            {count > 1 ? (
              <View
                accessible
                accessibilityLabel={t('updates.page', [index + 1, count])}
                accessibilityLiveRegion="polite"
                style={{ flexDirection: 'row', gap: 7, justifyContent: 'center', paddingTop: 12, paddingBottom: 14 }}
              >
                {pages.map((_, i) => (
                  <View
                    key={i}
                    style={{
                      height: 7,
                      width: index === i ? 20 : 7,
                      borderRadius: 9,
                      backgroundColor: index === i ? colors.gold500 : colors.borderStrong,
                    }}
                  />
                ))}
              </View>
            ) : (
              <View style={{ height: 16 }} />
            )}
            <FeedbackPressable
              accessibilityRole="button"
              accessibilityLabel={action}
              onPress={() => (last ? finish() : setIndex(index + 1))}
              style={{
                marginHorizontal: 20,
                minHeight: 50,
                padding: 8,
                borderRadius: radius.pill,
                backgroundColor: colors.ctaBackground,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ ...font.body(17, 'bold'), color: colors.ctaText }}>{action}</Text>
            </FeedbackPressable>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
