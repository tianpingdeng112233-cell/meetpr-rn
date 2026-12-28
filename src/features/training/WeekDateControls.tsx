import { useContext, useEffect, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Animated, Keyboard, ScrollView, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useStore } from 'zustand';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import { t } from '@/i18n';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import type { CalendarPage } from '@/domain/plan/week-strip';
import { weekDateLabel, weekMoveLabel } from './week-date-label';
import { HistoryPickerDemo } from './HistoryPickerDemo';
import type { HistoryIntroResult, TrainingIntro, WeekDateSession } from './week-dates';

// A new account session or a remounted training tab does not start a new app launch.
export const trainingIntroLaunch = { shown: false };

export function useTrainingIntro(session: WeekDateSession, eligible: boolean, defer: boolean,
  canMove: boolean, returning: HistoryIntroResult | undefined) {
  const blocked = useContext(StartupOverlayContext);
  const [keyboard, setKeyboard] = useState(() => Keyboard.isVisible());
  const [show, setShow] = useState<TrainingIntro>();
  const safe = eligible && !blocked && !keyboard;
  if (show && !safe) setShow(undefined);
  useEffect(() => {
    const opened = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const closed = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { opened.remove(); closed.remove(); };
  }, []);
  useEffect(() => {
    if (returning !== undefined) void session.rememberHistory(returning);
  }, [returning, session]);
  useEffect(() => {
    if (show || trainingIntroLaunch.shown) return;
    let active = true;
    void session.introduce({ safe, defer, shown: trainingIntroLaunch.shown, canMove, returning: returning === true }).then(key => {
      if (!active || !key || trainingIntroLaunch.shown) return;
      trainingIntroLaunch.shown = true;
      setShow(key);
    });
    return () => { active = false; };
  }, [session, safe, defer, canMove, returning, show]);
  return {
    visible: !!show && safe,
    history: show === 'student_history_picker',
    dismiss: () => { setShow(undefined); if (show) void session.acknowledge(show); },
  };
}

function Demonstration() {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(265);
  useEffect(() => {
    if (reduced) return;
    const animation = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration: 3000, easing: value => value, useNativeDriver: true,
    }));
    animation.start();
    return () => animation.stop();
  }, [progress, reduced]);
  const translateX = reduced ? 0 : progress.interpolate({
    inputRange: [0, 0.3, 0.58, 0.92, 1], outputRange: [0, 0, width / 5, width / 5, 0],
  });
  const scale = reduced ? 1 : progress.interpolate({
    inputRange: [0, 0.22, 0.3, 0.58, 1], outputRange: [1, 1, 1.1, 1, 1],
  });
  const number = { ...font.mono(14, 'semibold'), color: colors.gold900 };
  return <View importantForAccessibility="no-hide-descendants" style={{ borderRadius: 16, backgroundColor: colors.bgBase, paddingHorizontal: 10 }}>
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ height: 98, flexDirection: 'row' }}>
      {[22, 23, 24, 25, 26].map(day => <View key={day} style={{ flex: 1, alignItems: 'center', paddingTop: 15 }}>
        <Text numberOfLines={1} style={{ ...font.body(11), color: colors.textMuted }}>{weekDateLabel('2026-12-' + day, true)}</Text>
        <View style={{ position: 'absolute', top: 40, width: 33, height: 33, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
          backgroundColor: day === 25 ? colors.gold200 : 'transparent' }}>
          {day !== 23 && (day !== 24 || reduced) && <Text style={day === 25 ? number : { ...font.mono(14), color: colors.textMuted }}>{day}</Text>}
        </View>
      </View>)}
      <Animated.View style={{ position: 'absolute', left: '30%', marginLeft: -21, top: 36, width: 42, height: 42,
        backgroundColor: colors.gold200, borderColor: colors.gold500, borderRadius: 21, borderWidth: 2,
        alignItems: 'center', justifyContent: 'center', transform: [{ translateX }, { scale }] }}>
        {[23, 24].map(day => <Animated.Text key={day} style={[number, { position: 'absolute', opacity: reduced ? Number(day === 23)
          : progress.interpolate({ inputRange: [0, 0.50, 0.56, 0.96, 1], outputRange: day === 23 ? [1, 1, 0, 0, 1] : [0, 0, 1, 1, 0] }) }]}>{day}</Animated.Text>)}
        <View style={{ position: 'absolute', left: 16, top: 24 }}>
          <Svg width={30} height={34} viewBox="0 0 24 28">
            <Path d="M9 14V4.5a2 2 0 0 1 4 0V12l5.2 1.1a2.4 2.4 0 0 1 1.9 2.7l-.8 5.4A5 5 0 0 1 14.4 25.5h-2.6a5 5 0 0 1-4-2L3.7 17.8a1.9 1.9 0 0 1 2.9-2.4z"
              fill={colors.surfaceCard} stroke={colors.textPrimary} strokeWidth={1.5} />
          </Svg>
        </View>
      </Animated.View>
    </View>
  </View>;
}

export function TrainingIntroDialog({ dismiss, history }: { dismiss: () => void; history: boolean }) {
  const colors = useColors();
  return <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={dismiss}>
    <View style={{ flex: 1, backgroundColor: 'rgba(17,24,39,0.42)', justifyContent: 'center', paddingHorizontal: 28 }}>
      <View accessibilityViewIsModal style={{ alignSelf: 'center', width: '100%', maxWidth: history ? 334 : 340, maxHeight: '90%',
        borderRadius: 24, backgroundColor: colors.surfaceCard }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 22 }}>
          {history ? <HistoryPickerDemo /> : <>
          <Demonstration />
          <Text accessibilityRole="header" style={{ ...font.body(19, 'semibold'), color: colors.textPrimary, marginTop: 20, marginBottom: 6, textAlign: 'center' }}>{t('weekDates.title')}</Text>
          <Text style={{ ...font.body(15), lineHeight: 23, textAlign: 'center', color: colors.textSecondary }}>{t('weekDates.body')}{'\n'}{t('weekDates.arrows')}{'\n'}{t('weekDates.coach')}</Text>
          </>}
          <Pressable accessibilityRole="button" accessibilityLabel={t('weekDates.ok')} onPress={dismiss}
            style={{ marginTop: history ? 0 : 20, minHeight: 50, justifyContent: 'center', alignItems: 'center', borderRadius: radius.pill, backgroundColor: colors.ctaBackground }}>
            <Text style={{ ...font.body(16, 'semibold'), color: colors.ctaText }}>{t('weekDates.ok')}</Text>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

export function WeekDatePill({ session, bottom, onUndo }: { session: WeekDateSession; bottom: number; onUndo: (origin: CalendarPage) => void }) {
  const colors = useColors();
  const { undoable, receipt } = useStore(session.state);
  useEffect(() => {
    if (!receipt) return;
    const timer = setTimeout(() => session.state.setState({ receipt: undefined }), 2000);
    return () => clearTimeout(timer);
  }, [receipt, session]);
  const changes = undoable?.changes;
  if (!receipt && !changes) return null;
  const label = changes ? changes.length > 1 ? t('weekDates.count', [changes.length])
    : weekMoveLabel(changes[0].from_date, changes[0].to_date) : receipt;
  // Leave room for the 76dp timer on either edge, including its 16dp inset.
  return <View pointerEvents="box-none" style={{ position: 'absolute', bottom, left: 96, right: 96, alignItems: 'center' }}>
    <View style={{ maxWidth: '100%', flexDirection: 'row', minHeight: 34, alignItems: 'center', paddingHorizontal: 12,
      backgroundColor: colors.ctaFill, borderRadius: radius.pill, elevation: 4 }}>
      <Text accessibilityLiveRegion="polite" style={{ ...font.body(13, 'medium'), color: colors.inkOnCTAFill, flexShrink: 1, paddingVertical: 6 }}>{label}</Text>
      {changes && <Pressable accessibilityRole="button" accessibilityLabel={t('weekDates.undo')}
        onPress={() => { void session.undo(); if (undoable?.origin) onUndo(undoable.origin); }} onPressIn={() => session.hold(true)} onPressOut={() => session.hold(false)}
        style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', marginRight: -6, marginLeft: 4 }}>
        <Text style={{ ...font.body(13, 'semibold'), color: colors.gold300 }}>{t('weekDates.undo')}</Text>
      </Pressable>}
    </View>
  </View>;
}
