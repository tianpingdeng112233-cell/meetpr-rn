import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Text, View } from 'react-native';
import { openLegalDocument, PRIVACY_POLICY_URL } from '@/analytics/legal';
import { BUILD_TRACK } from '@/config/build-track';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { injuryPolicyUrl } from './injury-consent';

export function PrivacyLink({ expanded = false }) {
  const colors = useColors();
  return <Text accessibilityRole="link" onPress={() => void openLegalDocument(injuryPolicyUrl(BUILD_TRACK, PRIVACY_POLICY_URL))}
    style={{ ...font.body(14), color: colors.goldText, textDecorationLine: 'underline' }}>
    {t(expanded ? 'injury.policy' : 'appShell.privacy.policy')}
  </Text>;
}

export function InjuryNotice({ checked, disabled, onToggle, profile }: {
  checked: boolean; disabled: boolean; onToggle: () => void; profile: boolean;
}) {
  const colors = useColors();
  return <View style={{ borderRadius: radius.card, padding: 16, gap: 10, backgroundColor: colors.surfaceCard, borderColor: colors.borderDefault, borderWidth: 1 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <MaterialCommunityIcons name="shield-outline" size={18} color={colors.goldText} />
      <Text style={{ ...font.body(16, 'bold'), color: colors.textPrimary, flex: 1 }}>{t('injury.title')}</Text>
    </View>
    <Text style={{ ...font.body(14), lineHeight: 22, color: colors.textSecondary }}>
      {t('injury.notice', [t(profile ? 'injury.here' : 'injury.where')])}
    </Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 10, rowGap: 4 }}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} disabled={disabled} onPress={onToggle}
        style={{ flexDirection: 'row', maxWidth: '100%', alignItems: 'center', minHeight: 44, gap: 10 }}>
        <View style={{ width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 2,
          borderColor: checked ? colors.ctaBackground : colors.textMuted, backgroundColor: checked ? colors.ctaBackground : 'transparent' }}>
          {checked && <MaterialCommunityIcons name="check" size={16} color={colors.ctaText} />}
        </View>
        <Text style={{ ...font.body(14), color: colors.textPrimary, flexShrink: 1 }}>{t('injury.check')}</Text>
      </Pressable>
      <PrivacyLink />
    </View>
  </View>;
}
