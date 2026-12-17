import { openWebPage } from '@/analytics/legal';
import { Text, View } from 'react-native';
import publisher from '@/config/publisher.json';
import { BUILD_TRACK } from '@/config/build-track';
import { font, spacing, useColors } from '@/design';
import { MeetPRMark } from '@/design/MeetPRMark';
import { MyProfileDivider, MyProfileGroupCard } from '@/features/profile/components';
import { getMarketingVersion } from '@/features/profile/marketing-version';
import { ProfilePage, ProfilePageRow } from '@/features/profile/ProfilePage';
import { t } from '@/i18n';

export default function AboutMeetPRPage() {
  const colors = useColors();
  const version = getMarketingVersion();
  return <ProfilePage title={t('compliance.about')}>
    <View style={{ alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl }}>
      <MeetPRMark height={36} accessibilityLabel="MeetPR" />
      {version && <Text style={{ ...font.mono(14), color: colors.textSecondary }}>{t('compliance.version', [version])}</Text>}
    </View>
    <MyProfileGroupCard>
      <View style={{ padding: spacing.base, gap: spacing.xs }}>
        <Text style={{ ...font.body(15, 'semibold'), color: colors.textPrimary }}>{t('compliance.developer')}</Text>
        <Text style={{ ...font.body(13), color: colors.textSecondary }}>{publisher.legalName}</Text>
      </View>
      {BUILD_TRACK === 'china' && <><MyProfileDivider inset />
        <View style={{ paddingHorizontal: spacing.base, paddingVertical: spacing.point13, gap: spacing.point3 }}>
          <Text style={{ ...font.body(15, 'semibold'), color: colors.textPrimary }}>{t('compliance.filing')}</Text>
          <Text selectable style={{ ...font.body(13), color: colors.textMuted }}>{publisher.appRegistration}</Text>
        </View>
      </>}
      <MyProfileDivider inset />
      <ProfilePageRow singleLine title={t('compliance.website')} value="meetpr.cn" onPress={() => void openWebPage('https://meetpr.cn/')} />
    </MyProfileGroupCard>
  </ProfilePage>;
}
