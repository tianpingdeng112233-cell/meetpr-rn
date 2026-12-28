import { Fragment } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { font, spacing, useColors } from '@/design';
import { MyProfileDivider, MyProfileGroupCard } from '@/features/profile/components';
import { ProfilePage, ProfilePageRow } from '@/features/profile/ProfilePage';
import { SettingsSectionTitle } from '@/features/settings/SettingsPage';
import { useSelfRoute } from '@/features/self-train/context';
import { t } from '@/i18n';

const topics = ['bind', 'video', 'phone', 'data'] as const;
// Training alone has no coach to connect with, and its videos never leave the gallery.
const selfTopics = ['phone', 'data'] as const;

export default function HelpPage() {
  const colors = useColors();
  const router = useRouter();
  const self = useSelfRoute() === 'self';
  return <ProfilePage title={t('compliance.help')}>
    <SettingsSectionTitle>{t('compliance.faq')}</SettingsSectionTitle>
    <MyProfileGroupCard>
      {(self ? selfTopics : topics).map((topic, index) => <Fragment key={topic}>
        {index > 0 && <MyProfileDivider inset />}
        <View style={{ padding: spacing.base, gap: spacing.xs }}>
          <Text style={{ ...font.body(16, 'semibold'), color: colors.textPrimary }}>{t(`compliance.${topic}.q`)}</Text>
          <Text style={{ ...font.body(14), color: colors.textSecondary }}>{t(`compliance.${topic}.a`)}</Text>
        </View>
      </Fragment>)}
    </MyProfileGroupCard>
    <SettingsSectionTitle>{t('compliance.contact')}</SettingsSectionTitle>
    <MyProfileGroupCard><ProfilePageRow singleLine title={t('compliance.feedback')} onPress={() => router.push('/profile/feedback')} /></MyProfileGroupCard>
  </ProfilePage>;
}
