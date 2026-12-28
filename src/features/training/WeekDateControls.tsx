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
import { weekDateLabel } from './week-date-label';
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

function Demonstration({ duration = 3400 }: { duration?: number }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const animation = Animated.loop(Animated.timing(progress, {
      toValue: 1, duration, easing: value => value, useNativeDriver: true, isInteraction: false,
    }));
    animation.start();
    return () => animation.stop();
  }, [duration, progress, reduced]);
  const tween = (inputRange: number[], outputRange: number[], still: number) =>
    reduced ? still : progress.interpolate({ inputRange, outputRange });
  const pop = tween([0, .31, .43, .92, 1], [0, 0, 1, 1, 0], 1);
  const pick = tween([0, .62, .69, 1], [0, 0, 1, 1], 1);
  const row = (first: number, calendar: boolean) => <View style={{ flexDirection: 'row', height: 34 }}>
    {Array.from({ length: 7 }, (_, i) => {
      const day = (first + i - 1) % 31 + 1;
      const source = day === 23;
      return <View key={day} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ width: 29, height: 29, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
          borderColor: colors.textGhost, borderWidth: source && calendar ? 1 : 0,
          transform: [{ scale: source && !calendar ? tween([0, .15, .3, .43, 1], [1, 1, 1.16, 1, 1], 1) : 1 }] }}>
          <Text allowFontScaling={false} style={{ ...font.mono(13), color: colors.textSecondary }}>{day}</Text>
          {(source || day === 30) && <Animated.View style={{ position: 'absolute', width: 29, height: 29,
            alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.gold200,
            borderColor: colors.gold500, borderWidth: 2,
            opacity: !calendar ? 1 : source ? Animated.subtract(1, pick) : pick }}>
            <Text allowFontScaling={false} style={{ ...font.mono(13, 'semibold'), color: colors.gold900 }}>{day}</Text>
          </Animated.View>}
        </Animated.View>
      </View>;
    })}
  </View>;
  const headings = <View style={{ flexDirection: 'row' }}>
    {[21, 22, 23, 24, 25, 26, 27].map(day => <Text key={day} allowFontScaling={false}
      style={{ flex: 1, textAlign: 'center', ...font.body(10), color: colors.textMuted }}>{weekDateLabel('2026-12-' + day, true)}</Text>)}
  </View>;
  return <View importantForAccessibility="no-hide-descendants" style={{ height: 140, borderRadius: 16,
    backgroundColor: colors.bgBase, paddingHorizontal: 12, justifyContent: 'center' }}>
    {headings}{row(21, false)}
    <Animated.View style={{ position: 'absolute', top: 14, left: 8, right: 8, padding: 8, borderRadius: 14,
      backgroundColor: colors.surfaceCard, elevation: 3, opacity: pop,
      transform: [{ scale: tween([0, .31, .43, 1], [.82, .82, 1, 1], 1) }] }}>
      {headings}{row(21, true)}{row(28, true)}
    </Animated.View>
    <Animated.View style={{ position: 'absolute', left: '36%', top: 78, elevation: 4,
      opacity: tween([0, .1, .29, .36, .52, .6, .7, .8, 1], [0, 1, 1, 0, 0, 1, 1, 0, 0], 0),
      transform: [{ translateY: tween([0, .1, .26, .53, .62, .7, 1], [9, 0, 0, 24, 12, 12, 24], 0) }] }}>
      <Svg width={30} height={34} viewBox="0 0 24 28">
        <Path d="M9 14V4.5a2 2 0 0 1 4 0V12l5.2 1.1a2.4 2.4 0 0 1 1.9 2.7l-.8 5.4A5 5 0 0 1 14.4 25.5h-2.6a5 5 0 0 1-4-2L3.7 17.8a1.9 1.9 0 0 1 2.9-2.4z"
          fill={colors.surfaceCard} stroke={colors.textPrimary} strokeWidth={1.5} />
      </Svg>
    </Animated.View>
  </View>;
}

export function TrainingIntroDialog({ dismiss, history }: { dismiss: () => void; history: boolean }) {
  const colors = useColors();
  return <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={dismiss}>
    <View style={{ flex: 1, backgroundColor: colors.modalShadow, justifyContent: 'center', paddingHorizontal: 28 }}>
      <View accessibilityViewIsModal style={{ alignSelf: 'center', width: '100%', maxWidth: history ? 334 : 340, maxHeight: '90%',
        borderRadius: 24, backgroundColor: colors.surfaceCard }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingTop: 22 }}>
          {history ? <HistoryPickerDemo /> : <>
          <Demonstration />
          <Text accessibilityRole="header" style={{ ...font.body(19, 'semibold'), color: colors.textPrimary, marginTop: 20, marginBottom: 6, textAlign: 'center' }}>{t('weekDates.title')}</Text>
          <Text style={{ ...font.body(15), lineHeight: 23, textAlign: 'center', color: colors.textSecondary }}>{t('weekDates.body')}{'\n'}{t('weekDates.coach')}</Text>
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
  const label = undoable?.label ?? receipt;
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
