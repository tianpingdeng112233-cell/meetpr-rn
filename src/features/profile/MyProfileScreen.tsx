import { BUILD_TRACK } from '@/config/build-track';
import { ModeRow } from '@/features/self-train/views/Mode';
import { useUnboundShell, shellCoachName } from '@/navigation/unbound-shell';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useOnboardingProfile } from '@/api/domains/onboarding';
import { useMineBindRequest } from '@/api/domains/bind';
import { useSessionStore } from '@/api/session';
import { Card, Screen, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { injuryConsent } from '@/features/onboarding/injury-consent';
import { ProgressMenuRow } from '@/features/history/ProgressMenuRow';
import { MyProfileHeader } from './MyProfileHeader';
import { ProfileIdentityCard } from './ProfileIdentityCard';
import { ProfileText } from './components';
import { profileCoachName, profileIdentity, profileMenuValues } from './model';
import { ProfileEditor } from './ProfileEditor';

export function MyProfileScreen({ editSection, onEditClose }: { editSection?: 'basics' | 'weight' | 'note'; onEditClose?: () => void } = {}) {
  const shell = useUnboundShell();
  const user = useSessionStore(state => state.account ?? state.user);
  const studentId = user?.id ?? '';
  const profile = useOnboardingProfile(studentId);
  const binding = useMineBindRequest();
  const router = useRouter();
  const colors = useColors();
  const blank = !profile.data && (profile.isPending || profile.isError);
  const values = !blank && profile.data ? profileMenuValues(profile.data) : { about: '', health: '' };
  const coachLabel = shell ? (shell.pending ? t('shell.pendingCoach', [shellCoachName(shell.pending)]) : t('shell.profileConnect'))
    : binding.isPending || binding.isError ? '' : profileCoachName(binding.data?.bind_request);
  return <Screen edges={['top']}><ScrollView contentContainerStyle={{ padding: spacing.pageHorizontal, gap: spacing.base, paddingBottom: spacing.xl }} refreshControl={<RefreshControl tintColor={colors.gold500} refreshing={profile.isRefetching} onRefresh={() => void profile.refetch()} />}>
    <MyProfileHeader />
    <ProfileIdentityCard identity={profileIdentity(user, BUILD_TRACK === 'china' ? user?.name : undefined)} coach={coachLabel} onCoachPress={shell?.openDetails} hideLifts={Boolean(shell && !profile.data)} profile={profile.data ?? null} blank={blank} />
    <View style={{ gap: spacing.point10 }}>
      {shell && !profile.data ? null : !blank && !profile.data ? <Card><ProfileText>{t('student.myProfileView.copy001')}</ProfileText></Card> :
        <ProgressMenuRow icon="account-outline" title={t('student.rn.profile.about')} value={values.about} onPress={() => router.push('/profile/about')} />}
      {(!shell || profile.data) && <ProgressMenuRow icon="heart-outline" title={t('student.rn.profile.health')}
        highlighted={!profile.isError && injuryConsent(profile.data).status === 'pending'}
        value={profile.isError ? '' : profile.data === null ? t('student.myProfileV3Presentation.copy010') : values.health}
        onPress={() => router.push('/profile/health')} />}
      <ModeRow />
      <ProgressMenuRow icon="tune-variant" title={t('student.rn.profile.settings')} value="" onPress={() => router.push('/profile/settings')} />
    </View>
    {profile.isError ? <Pressable accessibilityRole="button" onPress={() => void profile.refetch()}><ProfileText>{t('student.myProfileView.copy002')}</ProfileText></Pressable> : null}
  </ScrollView>
    {editSection && onEditClose && !profile.isPending && !profile.isError ? <ProfileEditor key={`${studentId}:${editSection}`} section={editSection} profile={profile.data ?? null} onClose={onEditClose} /> : null}
  </Screen>;
}
