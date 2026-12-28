import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { useStore } from 'zustand';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import type { CalendarPage } from '@/domain/plan/week-strip';
import type { WeekDateSession } from './week-dates';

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
