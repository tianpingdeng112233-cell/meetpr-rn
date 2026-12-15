import { useRouter } from 'expo-router';
import { KeyboardAvoidingView } from 'react-native';
import { useOnboardingProfile } from '@/api/domains/onboarding';
import { useSessionStore } from '@/api/session';
import { Screen } from '@/design';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { t } from '@/i18n';
import { ProfilePage, ProfilePageStatus } from './ProfilePage';
import { ProfileEditor } from './ProfileEditor';

export function ProfileHealthScreen() {
  const studentId = useSessionStore(state => state.user?.id ?? '');
  const profile = useOnboardingProfile(studentId);
  const router = useRouter();
  const title = t('student.rn.profile.health');
  if (profile.data === undefined) return <ProfilePage title={title}>
    <ProfilePageStatus pending={profile.isPending} failed={profile.isError} retry={() => void profile.refetch()} />
  </ProfilePage>;
  const back = () => router.back();
  return <Screen>
    <ProgressPageHeader title={title} onBack={back} />
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      {profile.isError && <ProfilePageStatus pending={false} failed retry={() => void profile.refetch()} />}
      <ProfileEditor key={studentId} section="injuries" readFailed={profile.isError} profile={profile.data} onClose={back} />
    </KeyboardAvoidingView>
  </Screen>;
}
