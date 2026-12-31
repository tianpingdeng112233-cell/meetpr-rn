import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { createUUID } from '@/analytics/uuid';
import { ApiError, isContentBlocked } from '@/api/client';
import { planKeys, plansRepository, type PlanDay, type PlanDetail } from '@/api/domains/plans';
import { setKeys } from '@/api/domains/sets';
import { useSessionStore } from '@/api/session';
import { isDaySkipDemo } from '@/demo/mode';
import { AppButton, font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { coachFeedback } from '@/navigation/student-feedback';
import { Modal } from '@/navigation/student-visibility';
import { updateSnapshotPlan } from './set-sync/workout-snapshot';
import { weekDateLabel } from './week-date-label';

type Props = {
  plan: PlanDetail;
  day: PlanDay;
  date: string;
  coach: string;
  canManage: boolean;
  open: boolean;
  setOpen(value: boolean): void;
};

export function DaySkip({ plan, day, date, coach, canManage, open, setOpen }: Props) {
  const colors = useColors();
  const client = useQueryClient();
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = day.skip?.status;
  const approved = status === 'approved';
  const pending = status === 'pending';
  const label = t(approved ? 'daySkip.restore' : pending ? 'daySkip.withdraw' : 'daySkip.ask');
  const close = () => {
    setOpen(false);
    setError('');
  };
  async function submit(request?: { id: string; reason: string }) {
    if (sending.current || !canManage) return;
    sending.current = true;
    setBusy(true);
    setError('');
    const active = () => useSessionStore.getState().user?.id === plan.trainee_id;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const skip = request
        ? (await plansRepository.requestDaySkip(day.id, request.id, request.reason, controller.signal)).skip
        : await plansRepository.removeDaySkip(day.id, controller.signal).then(() => null);
      const queryKey = planKeys.detail(plan.id);
      if (!active()) return;
      await client.cancelQueries({ queryKey });
      if (!active()) return;
      const apply = (current: PlanDetail) => ({
        ...current,
        days: current.days.map((item) => (item.id === day.id ? { ...item, skip } : item)),
      });
      client.setQueryData<PlanDetail>(queryKey, (current = plan) => apply(current));
      void updateSnapshotPlan(plan.trainee_id, plan.id, apply).catch(() => {});
      close();
      if (!request) coachFeedback.toast(t(approved ? 'daySkip.restored' : 'daySkip.withdrawn'));
      else if (skip?.status === 'pending') coachFeedback.toast(t('daySkip.sent', [coach]));
      void client.invalidateQueries({ queryKey: planKeys.all });
    } catch (cause) {
      if (!active()) return;
      if (cause instanceof ApiError && cause.status === 409) {
        close();
        void client.invalidateQueries({ queryKey: planKeys.all });
        if (cause.code === 'DAY_HAS_RECORDS') void client.invalidateQueries({ queryKey: [...setKeys.all, plan.trainee_id] });
        coachFeedback.toast(t('daySkip.changed'));
      } else if (request) {
        setError(t(isContentBlocked(cause) ? 'chat.contentBlocked' : 'compliance.failed'));
      } else coachFeedback.toast(t('weekDates.offline'));
    } finally {
      clearTimeout(timeout);
      sending.current = false;
      setBusy(false);
    }
  }
  const decide = (decision: 'approved' | 'declined') => {
    if (process.env.EXPO_PUBLIC_DEMO_MODE !== '1' || !isDaySkipDemo()) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const demo = require('@/demo/backend') as typeof import('@/demo/backend');
    demo.decideDemoSkip(day.id, decision);
    void client.invalidateQueries({ queryKey: planKeys.all });
  };
  if (open) return <ReasonDialog date={date} busy={busy} eligible={canManage} error={error} close={close} send={submit} />;
  const tone = approved ? colors.textSecondary : colors.goldText;
  return (
    <>
      {(approved || pending) && (
        <View style={[styles.pill, { backgroundColor: approved ? colors.borderSubtle : colors.goldSoft }]}>
          <MaterialCommunityIcons name={approved ? 'skip-next-outline' : 'clock-outline'} size={15} color={tone} />
          <Text
            onPress={
              pending && isDaySkipDemo()
                ? () =>
                    Alert.alert(t('training.allDay.coach'), day.skip?.reason, [
                      { text: t('updates.cancel'), style: 'cancel' },
                      { text: t('daySkip.declined'), onPress: () => decide('declined') },
                      { text: t('daySkip.approved'), onPress: () => decide('approved') },
                    ])
                : undefined
            }
            style={{ ...font.body(13, 'semibold'), flexShrink: 1, color: tone }}
          >
            {approved ? t('daySkip.approved') : t('daySkip.pending', [coach])}
          </Text>
        </View>
      )}
      {canManage && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          disabled={busy}
          onPress={() => (approved || pending ? void submit() : setOpen(true))}
          hitSlop={4}
          style={[
            styles.pill,
            { minHeight: 36, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceCard },
          ]}
        >
          {!approved && !pending && <MaterialCommunityIcons name="skip-next-outline" size={16} color={colors.textPrimary} />}
          <Text style={{ ...font.body(14, 'semibold'), color: colors.textPrimary }}>{label}</Text>
        </Pressable>
      )}
    </>
  );
}

function ReasonDialog({
  date,
  busy,
  eligible,
  error,
  close,
  send,
}: {
  date: string;
  busy: boolean;
  eligible: boolean;
  error: string;
  close(): void;
  send(request: { id: string; reason: string }): void;
}) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  // Reserve the two outer gutters, card padding, button gap and label inset.
  const labelWidth = { maxWidth: (width - 32 - 36 - 10) / 2 - 10 };
  const [id] = useState(createUUID);
  const [reason, setReason] = useState('');
  const input = useRef<TextInput>(null);
  const canSend = eligible && !!reason.trim();
  const dismiss = () => {
    if (!busy && !reason) close();
  };
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={dismiss}
      // Android ignores autoFocus's keyboard request until the dialog window has focus.
      onShow={() => setTimeout(() => input.current?.focus(), 60)}
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: 'rgba(17,24,39,0.38)' }}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
          <Pressable testID="skip-backdrop" accessible={false} feedback="none" style={StyleSheet.absoluteFill} onPress={dismiss} />
          <View
            accessibilityViewIsModal
            style={{
              maxHeight: '100%',
              borderRadius: 26,
              backgroundColor: colors.surfaceCard,
              paddingHorizontal: 18,
              paddingTop: 20,
              paddingBottom: 16,
            }}
          >
            <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}>
              <Text accessibilityRole="header" style={{ ...font.body(18, 'semibold'), color: colors.textPrimary, marginBottom: 14 }}>
                {t('daySkip.ask')} <Text style={{ ...font.body(16), color: colors.textMuted }}>{weekDateLabel(date)}</Text>
              </Text>
              <TextInput
                ref={input}
                multiline
                underlineColorAndroid="transparent"
                editable={!busy}
                value={reason}
                onChangeText={(value) => setReason(Array.from(value).slice(0, 200).join(''))}
                placeholder={t('daySkip.reason')}
                accessibilityLabel={t('daySkip.reason')}
                placeholderTextColor={colors.textDisabled}
                style={{
                  ...font.body(16),
                  color: colors.textPrimary,
                  textAlignVertical: 'top',
                  height: 104,
                  padding: 12,
                  borderWidth: 1.5,
                  borderColor: colors.gold500,
                  borderRadius: 14,
                }}
              />
              {!!error && (
                <Text accessibilityLiveRegion="polite" style={{ ...font.body(14), color: colors.danger }}>
                  {error}
                </Text>
              )}
            </ScrollView>
            <View style={{ flexDirection: 'row', marginTop: 14, gap: 10 }}>
              <AppButton
                label={t('updates.cancel')}
                variant="secondary"
                disabled={busy}
                style={styles.button}
                labelStyle={[styles.label, labelWidth]}
                onPress={close}
              />
              <AppButton
                label={t('daySkip.send')}
                disabled={busy || !canSend}
                labelStyle={[styles.label, labelWidth, { color: canSend ? colors.inkOnCTAFill : colors.textDisabled }]}
                style={[styles.button, { backgroundColor: canSend ? colors.gold500 : colors.borderSubtle }]}
                onPress={() => send({ id, reason: reason.trim() })}
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 28,
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    maxWidth: '100%',
  },
  button: { flex: 1, paddingHorizontal: 4 },
  label: { ...font.body(17, 'semibold'), flexShrink: 1, textAlign: 'center' },
});
