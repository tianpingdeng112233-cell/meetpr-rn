import { useStudentFeedback } from '@/navigation/student-feedback';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type ReactNode, useContext, useEffect, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { ScrollView, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useOnboardingProfile } from '@/api/domains/onboarding';
import { AppButton, font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { PrivacyLink } from '@/features/onboarding/InjuryNotice';
import { injuryConsent, shouldPrompt } from '@/features/onboarding/injury-consent';
import { t } from '@/i18n';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { injuryLabels } from './model';
import { useInjuryActions } from './useInjuryActions';

export function InjuryConsentSheet({ studentId, children }: { studentId: string; children?: ReactNode }) {
  const feedback = useStudentFeedback();
  const colors = useColors();
  const blocked = useContext(StartupOverlayContext);
  const profile = useOnboardingProfile(studentId);
  const status = injuryConsent(profile.isError ? undefined : profile.data).status;
  const key = `meetpr.injury-consent.seen.v1.${studentId}`;
  const [seen, setSeen] = useState<boolean | null>(null);
  const { busy, error, run, confirmDelete } = useInjuryActions(studentId, () => setSeen(true));
  useEffect(() => {
    if (status !== 'pending' || seen !== null) return;
    let active = true;
    void AsyncStorage.getItem(key).then(value => {
      if (active) setSeen(value === '1');
    }).catch(() => { if (active) setSeen(true); });
    return () => { active = false; };
  }, [key, seen, status]);

  const visible = shouldPrompt(status, seen !== false, blocked);
  useEffect(() => {
    if (visible) void AsyncStorage.setItem(key, '1').catch(() => {});
  }, [key, visible]);

  // Only descendants wait for this check. The sheet follows the parent overlay.
  const checking = profile.isPending || (status === 'pending' && seen === null);
  const tabs = <StartupOverlayContext.Provider value={blocked || checking || visible}>
    {children}
  </StartupOverlayContext.Provider>;
  if (!visible || !profile.data) return <>{tabs}</>;
  const content = [injuryLabels(profile.data).join(t('injury.separator')), profile.data.injury_notes].filter(Boolean).join(' · ');
  const close = () => {
    if (busy) return;
    setSeen(true);
    feedback.android(t('injury.dismissed'), ToastAndroid.SHORT);
  };
  return <>{tabs}<Modal visible transparent animationType="slide" onRequestClose={close} statusBarTranslucent>
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable testID="injury-backdrop" feedback="none" accessible={false} onPress={close}
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(17,24,39,0.45)' }]} />
      <SafeAreaView edges={['bottom']} style={{ maxHeight: '90%', backgroundColor: colors.surfaceCard, borderTopLeftRadius: 22, borderTopRightRadius: 22 }}>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 28, gap: 12 }}>
          <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: colors.borderDefault }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <MaterialCommunityIcons name="shield-outline" color={colors.goldText} size={18} />
            <Text accessibilityRole="header" style={{ ...font.body(19, 'bold'), color: colors.textPrimary, flex: 1 }}>{t('injury.sheetTitle')}</Text>
            <Pressable accessibilityLabel={t('training.explainer.close')} accessibilityRole="button" disabled={busy} onPress={close}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 }}>
              <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <Text style={{ ...font.body(14), lineHeight: 22, color: colors.textSecondary }}>{t('injury.sheetBody')}</Text>
          <View style={{ borderRadius: radius.control, backgroundColor: colors.bgBase, paddingVertical: 10, paddingHorizontal: 14, gap: 4 }}>
            <Text style={{ ...font.body(12), color: colors.textMuted }}>{t('injury.entered')}</Text>
            <Text style={{ ...font.body(15), color: colors.textPrimary }}>{content}</Text>
          </View>
          {error && <Text accessibilityRole="alert" style={{ ...font.body(14), color: colors.danger }}>{t(error)}</Text>}
          <AppButton label={t('injury.agree')} disabled={busy} onPress={() => void run({ type: 'agree' })} />
          <AppButton variant="secondary" label={t('injury.sheetReject')} disabled={busy} labelStyle={{ color: colors.danger, textAlign: 'center' }}
            onPress={() => confirmDelete('reject')} />
          <Text style={{ ...font.body(13), textAlign: 'center', color: colors.textMuted }}>{t('injury.later')} · <PrivacyLink /></Text>
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal></>;
}
