import { useCallback, useRef, useState, type ReactNode } from 'react';
import { BackHandler, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { chatRepository, reportReasons, type ContentReport } from '@/api/domains/chat';
import { ApiError } from '@/api/client';
import { AppButton, font, fontMetrics, radius, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { coachFeedback } from '@/navigation/student-feedback';
import { t } from '@/i18n';
import type { StudentTimelineItem } from './student-timeline';

type Reason = ContentReport['reason'];
export function useConversationReport(conversationId: string) {
  const [step, setStep] = useState<'chat' | 'menu' | 'pick' | 'reason'>('chat');
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState<Reason | null>(null);
  const [explanation, setExplanation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const historyCheck = useRef(0);
  const [historyStatus, setHistoryStatus] = useState<'checking' | 'ready' | 'failed'>('ready');
  const back = useCallback(() => {
    if (step === 'chat') return false;
    if (!submitting.current) {
      if (step === 'pick') ++historyCheck.current;
      setStep(step === 'reason' ? 'pick' : 'chat');
      if (step === 'pick') setSelected([]);
    }
    return true;
  }, [step]);
  useFocusEffect(useCallback(() => {
    if (step === 'chat') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [step, back]));
  async function start(refreshHistory: () => Promise<boolean>) {
    const check = ++historyCheck.current;
    setSelected([]); setReason(null); setExplanation(''); setError(''); setStep('pick');
    setHistoryStatus('checking');
    try {
      const current = await refreshHistory();
      if (check === historyCheck.current) setHistoryStatus(current ? 'ready' : 'failed');
    } catch {
      if (check === historyCheck.current) setHistoryStatus('failed');
    }
  }
  function toggle(id: string, eligible: ReadonlySet<string>) {
    if (!eligible.has(id)) return;
    if (!selected.includes(id) && selected.filter(key => eligible.has(key)).length >= 50) coachFeedback.toast(t('chat.report.limit'), 'notice');
    setSelected(previous => {
      const current = previous.filter(key => eligible.has(key));
      if (current.includes(id)) return current.filter(key => key !== id);
      return current.length < 50 ? [...current, id] : current;
    });
  }
  async function submit(items: ContentReport['items']) {
    if (!reason || submitting.current) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      await chatRepository.report(conversationId, { reason, items, ...(explanation.trim() ? { explanation: explanation.trim() } : {}) });
      ++historyCheck.current;
      setStep('chat'); setSelected([]); coachFeedback.toast(t('chat.report.received'), 'receipt');
    } catch (cause) {
      setError(t(cause instanceof ApiError && cause.status === 429 ? 'chat.report.rate' : 'chat.report.failed'));
    } finally { submitting.current = false; setBusy(false); }
  }
  return { step, setStep, back, start, historyStatus, selected, toggle, reason, setReason, explanation, setExplanation, busy, error, submit };
}

type ReportFlow = ReturnType<typeof useConversationReport>;
export function reportItem(item: StudentTimelineItem, coachId: string): ContentReport['items'][number] | null {
  if (item.kind === 'message' && !item.message.removed && item.message.sender_id === coachId)
    return { kind: 'message', id: item.message.id };
  if (item.kind === 'feedback' && !item.feedback.removed && item.feedback.coach_id === coachId)
    return { kind: 'feedback', id: item.feedback.id };
  return null;
}

export function ReportPickRow({ item, coachId, checked, disabled, toggle, children }: { disabled: boolean; item: StudentTimelineItem; coachId: string; checked: boolean; toggle: () => void; children: ReactNode }) {
  const colors = useColors();
  const content = <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ flex: 1 }}>{children}</View>;
  if (!reportItem(item, coachId)) return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ opacity: 0.38 }}>{children}</View>;
  const label = item.kind === 'feedback' ? item.feedback.text : item.kind === 'message'
    ? item.message.video_id ? t('chat.playVideo') : item.message.body || t('chat.image') : undefined;
  return <Pressable accessibilityRole="checkbox" accessibilityLabel={label} accessibilityState={{ checked, disabled }} disabled={disabled} onPress={toggle}
    style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.point10, minHeight: spacing.minimumHitTarget }}>
    <View style={{ width: spacing.lg, height: spacing.lg, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5,
      borderColor: checked ? colors.ctaBackground : colors.borderStrong, backgroundColor: checked ? colors.ctaBackground : colors.surfaceCard }}>
      {checked ? <MaterialCommunityIcons name="check" size={spacing.base} color={colors.ctaText} /> : null}
    </View>{content}
  </Pressable>;
}

export function ReportHeader({ flow }: { flow: ReportFlow }) {
  const colors = useColors();
  const pick = flow.step === 'pick';
  return <View style={{ paddingHorizontal: spacing.base, height: 63, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: pick ? 1 : 0, borderColor: colors.borderHairline }}>
    <Pressable accessibilityRole="button" accessibilityLabel={t(pick ? 'chat.cancel' : 'chat.back')} onPress={flow.back} disabled={flow.busy}
      style={{ minWidth: spacing.minimumHitTarget, height: spacing.minimumHitTarget, justifyContent: 'center', alignItems: 'center', backgroundColor: pick ? 'transparent' : colors.surfaceCard, borderRadius: radius.pill }}>
      {pick ? <Text style={{ ...font.body(fontMetrics.size15, 'medium'), color: colors.textSecondary }}>{t('chat.cancel')}</Text> : <MaterialCommunityIcons name="chevron-left" color={colors.textPrimary} size={spacing.lg} />}
    </Pressable>
    <Text style={{ ...font.body(fontMetrics.size17, 'bold'), color: colors.textPrimary }}>{t(pick ? 'chat.report.select' : 'chat.report')}</Text><View style={{ width: spacing.minimumHitTarget }} />
  </View>;
}

export function ReportReasons({ flow, submit }: { flow: ReportFlow; submit: () => void }) {
  const colors = useColors();
  return <>
    <ReportHeader flow={flow} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.base, gap: spacing.md }}>
      <View style={{ borderRadius: radius.modal, overflow: 'hidden', backgroundColor: colors.surfaceCard }}>
        {reportReasons.map((reason, index) => {
          const checked = flow.reason === reason;
          const label = t(`chat.report.${reason}`);
          return <Pressable key={reason} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked }} disabled={flow.busy} onPress={() => flow.setReason(reason)}
            style={{ minHeight: 54, paddingHorizontal: spacing.base, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: index ? 1 : 0, borderColor: colors.borderHairline }}>
            <Text style={{ ...font.body(fontMetrics.size16, 'semibold'), color: checked ? colors.textPrimary : colors.textSecondary }}>{label}</Text>
            <MaterialCommunityIcons name={checked ? 'radiobox-marked' : 'radiobox-blank'} size={spacing.lg} color={checked ? colors.ctaBackground : colors.borderStrong} />
          </Pressable>;
        })}
      </View>
      <TextInput accessibilityLabel={t('chat.report.note')} placeholder={t('chat.report.note')} placeholderTextColor={colors.textMuted} multiline maxLength={500} editable={!flow.busy}
        value={flow.explanation} onChangeText={flow.setExplanation} style={{ ...font.body(fontMetrics.size15), color: colors.textPrimary, textAlignVertical: 'top', padding: spacing.base, minHeight: 120, backgroundColor: colors.surfaceCard, borderRadius: radius.modal }} />
      {flow.error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{flow.error}</Text> : null}
    </ScrollView>
    <View style={{ padding: spacing.base }}><AppButton label={t('chat.report.submit')} loading={flow.busy} disabled={!flow.reason} onPress={submit} /></View>
  </>;
}
