import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { OnboardingProfile } from '@/api/domains/onboarding';
import { useSessionStore } from '@/api/session';
import { AppButton, Card, font, radius, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { PrivacyLink } from '@/features/onboarding/InjuryNotice';
import { InjuriesSection } from '@/features/onboarding/OnboardingSteps';
import { injuryEditorState } from '@/features/onboarding/injury-consent';
import { dateText, formFromServer, type OnboardingForm } from '@/features/onboarding/model';
import { t } from '@/i18n';
import { injuryLabels, profilePatch } from './model';
import { useInjuryActions } from './useInjuryActions';

export function InjuryEditor({ profile, readFailed }: { readFailed?: boolean; profile: OnboardingProfile | null }) {
  const studentId = useSessionStore(state => state.user?.id ?? '');
  const colors = useColors();
  const [draft, setDraft] = useState<OnboardingForm | null>(null);
  const [checked, setChecked] = useState(false);
  const { busy, error, run, confirmDelete } = useInjuryActions(studentId, () => {
    setChecked(false);
    setDraft(null);
  });
  const { status, canSave, grantFirst, visible } = injuryEditorState(
    readFailed ? undefined : profile, checked, !!draft || error === 'injury.unsaved',
  );
  const form = draft ?? formFromServer(status === 'granted' || readFailed ? profile : null);
  const grantedAt = profile?.injury_consent?.granted_at;
  const heading = { ...font.body(16, 'bold'), color: colors.textPrimary };
  const body = { ...font.body(14), lineHeight: 22, color: colors.textSecondary };
  const pending = status === 'pending';
  return <>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.pageHorizontal, gap: 16 }}>
      {pending && profile ? <>
        <Card style={{ gap: 10, padding: 16, borderWidth: 1.5, borderColor: colors.gold500, backgroundColor: colors.goldSoft, elevation: 0, shadowOpacity: 0 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <MaterialCommunityIcons name="shield-outline" color={colors.goldText} size={18} />
            <Text style={[heading, { flex: 1 }]}>{t('injury.banner')}</Text>
          </View>
          <Text style={body}>{t('injury.previous')}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <AppButton disabled={busy} style={{ flex: 1, minHeight: 46, paddingHorizontal: 8 }} label={t('injury.agree')} onPress={() => void run({ type: 'agree' })} />
            <AppButton disabled={busy} style={{ flex: 1, minHeight: 46, paddingHorizontal: 8 }} variant="secondary" labelStyle={{ color: colors.danger, textAlign: 'center' }}
              label={t('injury.reject')} onPress={() => confirmDelete('reject')} />
          </View>
          <PrivacyLink expanded />
        </Card>
        <View style={{ gap: 8 }}>
          <Text style={heading}>{t('injury.areas')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {profile.injury_areas?.length ? injuryLabels(profile).map((label, index) =>
              <Text key={index} style={{ ...font.body(14, 'semibold'), borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 7,
                backgroundColor: colors.goldSoft, color: colors.goldText, borderWidth: 1, borderColor: colors.gold500 }}>{label}</Text>)
              : <Text style={body}>{t('injury.empty')}</Text>}
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <Text style={heading}>{t('injury.notes')}</Text>
          <Text style={{ ...font.body(15), color: colors.textPrimary, padding: 14, borderWidth: 1, borderColor: colors.borderDefault,
            borderRadius: 14, backgroundColor: colors.surfaceCard }}>{profile.injury_notes || t('injury.empty')}</Text>
          <Text style={{ ...font.body(13), color: colors.textMuted }}>{t('injury.readOnly')}</Text>
        </View>
      </> : <>
        <InjuriesSection profileLayout granted={status === 'granted'} readOnly={readFailed} form={form}
          consent={{ checked, busy, onToggle: () => {
            if (checked) setDraft(null);
            setChecked(!checked);
          } }}
          update={patch => setDraft(previous => ({ ...(previous ?? form), ...patch }))} />
        {status === 'granted' && <Card style={{ gap: 10, padding: 16, borderWidth: 1, borderColor: colors.borderDefault }}>
          {error !== 'injury.unsaved' && <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <MaterialCommunityIcons name="shield-outline" color={colors.success} size={18} />
            <Text style={[heading, { flex: 1 }]}>{t('injury.granted')}</Text>
            {grantedAt && <Text style={{ ...font.body(13), color: colors.textMuted }}>{dateText(new Date(grantedAt))}</Text>}
          </View>}
          {visible && <Text style={body}>{t('injury.visible')}</Text>}
          <Pressable accessibilityRole="button" disabled={busy} style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => confirmDelete('withdraw')}>
            <Text style={{ ...font.body(15, 'semibold'), color: colors.danger }}>{t('injury.withdraw')}</Text>
          </Pressable>
        </Card>}
      </>}
    </ScrollView>
    {error && <Text accessibilityRole="alert" style={{ ...body, color: colors.danger, textAlign: 'center', padding: 8 }}>{t(error)}</Text>}
    {!readFailed && !pending && <AppButton disabled={busy || !canSave} style={{ margin: spacing.pageHorizontal }} label={t('student.profileCardsSection.copy013')}
      onPress={() => { if (canSave) void run({ type: 'save', grantFirst, patch: profilePatch(4, form, 'injuries') }); }} />}
  </>;
}
