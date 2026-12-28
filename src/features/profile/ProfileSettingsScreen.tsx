import { useStudentFeedback } from '@/navigation/student-feedback';
import { SelfContext, useSelfValue } from '@/features/self-train/context';
import { useContext, useState } from 'react';
import { Alert, Text, ToastAndroid, View } from 'react-native';
import { useRouter } from 'expo-router';
import { openWebPage, PRIVACY_POLICY_URL, TERMS_URL } from '@/analytics/legal';
import { withdrawPrivacyNotice } from '@/analytics/client';
import { BUILD_TRACK } from '@/config/build-track';
import { PrivacyResetContext } from '@/navigation/privacy-reset';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { useFinishReminder } from '@/features/settings/finish-reminder';
import { useDailyWeight } from '@/features/settings/daily-weight';
import { PendingSetsSignOut } from '@/features/training/set-sync/PendingSetsSignOut';
import { useOnboardingProfile } from '@/api/domains/onboarding';
import { useSessionStore } from '@/api/session';
import { font, GradientFill, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import { AccountSecuritySection } from '@/features/account/AccountSecuritySection';
import { TrainingReminderSettingsScreen } from '@/features/settings/TrainingReminderSettingsScreen';
import { useReminderPreference } from '@/features/settings/storage';
import { reminderSummary } from '@/features/settings/training-reminder';
import { getMarketingVersion } from './marketing-version';
import { MyProfileAppearanceRow } from './MyProfileAppearanceRow';
import { MyProfileDivider, MyProfileGroupCard } from './components';
import { ProfilePage, ProfilePageRow, ProfilePageStatus } from './ProfilePage';
function SettingsSwitch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled: boolean; onChange: (value: boolean) => void }) {
  const colors = useColors();
  return <FeedbackPressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on, disabled }} disabled={disabled}
    onPress={() => onChange(!on)} style={{ minWidth: 52, minHeight: 48, justifyContent: 'center' }}>
    <View style={{ width: 50, height: 30, borderRadius: 15, overflow: 'hidden', backgroundColor: colors.borderStrong, padding: 3, alignItems: on ? 'flex-end' : 'flex-start' }}>
      {on ? <GradientFill direction="horizontal" stops={[{ color: colors.gold400, offset: 0 }, { color: colors.gold500, offset: 1 }]} /> : null}
      <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.ctaTopHighlight }} />
    </View>
  </FeedbackPressable>;
}
function PreferenceRows({ studentId, trainingDays }: { studentId: string; trainingDays?: readonly string[] | null }) {
  const [page, setPage] = useState<'reminder' | null>(null);
  const self = useContext(SelfContext);
  const selfEnabled = useSelfValue(s => s.mode === 'self' ? !s.always : undefined);
  const finish = useFinishReminder(studentId);
  const weight = useDailyWeight(studentId);
  const colors = useColors();
  const reminder = useReminderPreference(studentId, trainingDays);
  return <>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
      <View style={{ flex: 1, gap: 4 }}><Text style={{ ...font.body(15), color: colors.textPrimary }}>{t('student.weightStrip.setting')}</Text><Text style={{ ...font.body(12), color: colors.textSecondary }}>{t('student.weightStrip.settingDetail')}</Text></View>
      <SettingsSwitch label={t('student.weightStrip.setting')} on={weight.data === true} disabled={weight.isPending || weight.save.isPending}
        onChange={value => weight.save.mutate(value)} />
    </View>
    {weight.isError || weight.save.isError ? <Text accessibilityRole="alert" style={{ ...font.body(13), color: colors.danger }}>{t('student.myProfileViewModel.copy002')}</Text> : null}
    <MyProfileDivider inset />
    <MyProfileAppearanceRow /><MyProfileDivider inset />
    <ProfilePageRow singleLine title={t('student.trainingReminderPreferenceRow.copy001')} value={reminder.isError ? t('student.myProfileView.copy002') : reminderSummary(reminder.settings)} onPress={() => { if (reminder.isError) void reminder.refetch(); else if (!reminder.isPending) setPage('reminder'); }} />
    <MyProfileDivider inset />
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 }}>
      <Text style={{ flex: 1, ...font.body(15, 'semibold'), color: colors.textPrimary }}>{t('training.finish.reminder')}</Text>
      <SettingsSwitch label={t('training.finish.reminder')} on={selfEnabled ?? finish.enabled} disabled={selfEnabled === undefined && (finish.loading || finish.save.isPending)}
        onChange={value => selfEnabled === undefined ? finish.save.mutate(value) : void self?.setAlways(!value)} />
    </View>
    {finish.save.isError && <Text accessibilityRole="alert" style={{ ...font.body(13), color: colors.danger }}>{t('student.myProfileViewModel.copy002')}</Text>}
    {page === 'reminder' ? <TrainingReminderSettingsScreen studentId={studentId} initial={reminder.settings} onClose={() => setPage(null)} /> : null}
  </>;
}
function WithdrawConsentRow({ request }: { request: () => void }) {
  return <ProfilePageRow singleLine title={t('compliance.withdraw')} onPress={() => {
    Alert.alert(t('compliance.withdraw'), t('compliance.withdrawBody'), [
      { text: t('designSystem.action.cancel'), style: 'cancel' },
      { text: t('compliance.confirmWithdrawal'), style: 'destructive', onPress: request },
    ]);
  }} />;
}

function PrivacyRows({ studentId }: { studentId: string }) {
  const feedback = useStudentFeedback();
  const reset = useContext(PrivacyResetContext);
  const withdraw = async () => {
    const failureMessage = t('compliance.withdrawFailed');
    try {
      try {
        await withdrawPrivacyNotice();
      } finally {
        // The network gate is closed even if local analytics cleanup failed.
        reset();
        if (useSessionStore.getState().user?.id === studentId) await useSessionStore.getState().logout();
      }
    } catch {
      feedback.android(failureMessage, ToastAndroid.LONG);
    }
  };
  return <>
    <MyProfileDivider inset />
    <ProfilePageRow singleLine title={t('compliance.collection')} onPress={() => void openWebPage('https://meetpr.cn/privacy/collection/')} />
    <MyProfileDivider inset />
    <ProfilePageRow singleLine title={t('compliance.sdk')} onPress={() => void openWebPage('https://meetpr.cn/privacy/sdk/')} />
    <MyProfileDivider inset />
    <PendingSetsSignOut onSignOut={withdraw} Trigger={WithdrawConsentRow} />
  </>;
}

export function ProfileSettingsScreen() {
  const studentId = useSessionStore(state => state.user?.id ?? '');
  const profile = useOnboardingProfile(studentId);
  const colors = useColors();
  const router = useRouter();
  const labelStyle = { ...font.body(13), color: colors.textMuted, marginLeft: spacing.xs, marginBottom: -spacing.sm };
  return <ProfilePage title={t('student.rn.profile.settings')}>
    <Text style={labelStyle}>{t('student.studentRootView.copy002')}</Text>
    <MyProfileGroupCard><PreferenceRows key={studentId} studentId={studentId} trainingDays={profile.data?.training_days} /></MyProfileGroupCard>
    <Text style={labelStyle}>{t('student.rn.profile.account')}</Text>
    <AccountSecuritySection studentId={studentId} />
    {profile.isError ? <ProfilePageStatus pending={false} failed retry={() => void profile.refetch()} /> : null}
    <Text style={labelStyle}>{t('compliance.group')}</Text>
    <MyProfileGroupCard>
      <ProfilePageRow singleLine title={t('compliance.help')} onPress={() => router.push('/profile/help')} />
      <MyProfileDivider inset />
      <ProfilePageRow singleLine title={t('appShell.privacy.terms')} onPress={() => void openWebPage(TERMS_URL)} />
      <MyProfileDivider inset />
      <ProfilePageRow singleLine title={t('appShell.privacy.policy')} onPress={() => void openWebPage(PRIVACY_POLICY_URL)} />
      {BUILD_TRACK === 'china' && <PrivacyRows studentId={studentId} />}
      <MyProfileDivider inset />
      <ProfilePageRow singleLine title={t('compliance.permissions')} onPress={() => router.push('/profile/permissions')} />
      <MyProfileDivider inset />
      <ProfilePageRow singleLine title={t('compliance.about')} value={getMarketingVersion()} onPress={() => router.push('/profile/about-meetpr')} />
    </MyProfileGroupCard>
    <PendingSetsSignOut />
  </ProfilePage>;
}
