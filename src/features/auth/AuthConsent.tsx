import { useState } from 'react';
import { Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { openLegalDocument, PRIVACY_POLICY_URL, TERMS_URL } from '@/analytics/legal';
import { BUILD_TRACK } from '@/config/build-track';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';

import { authTypography } from './auth-typography';

export function useAuthConsent() {
  const [state, setState] = useState<'unchecked' | 'required' | 'checked'>('unchecked');
  return {
    checked: state === 'checked',
    hint: state === 'required' ? t('auth.consentRequired') : null,
    toggle: () => setState(value => value === 'checked' ? 'unchecked' : 'checked'),
    reset: () => setState('unchecked'),
    validate() {
      if (state === 'checked') return true;
      setState('required');
      return false;
    },
  };
}

type Props = {
  required?: boolean;
  checked: boolean;
  toggle: () => void;
  disabled: boolean;
  onError: (error: unknown) => void;
};

export function AuthConsent({ required, checked, toggle, disabled, onError }: Props) {
  const colors = useColors();
  const prefix = t('auth.consentPrefix');
  const terms = t('auth.consentTerms');
  const and = t('auth.consentAnd');
  const privacy = t('auth.consentPrivacy');
  const privacyUrl = BUILD_TRACK === 'china' ? PRIVACY_POLICY_URL : 'https://meetpr.app/privacy/en';
  const link = { ...font.body(13, 'semibold'), ...authTypography(), color: required ? colors.danger : colors.goldCTA };
  const onToggle = disabled ? undefined : toggle;

  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
    <Pressable accessibilityRole="checkbox" accessibilityLabel={prefix + terms + and + privacy}
      accessibilityState={{ checked, disabled }} disabled={disabled} onPress={toggle}
      hitSlop={12} style={{
        width: 18, height: 18, borderRadius: 9, borderWidth: 1,
        borderColor: required ? colors.danger : checked ? colors.gold500 : colors.textMuted,
        backgroundColor: checked ? colors.gold500 : 'transparent',
        alignItems: 'center', justifyContent: 'center',
      }}>
      {checked ? <Svg width={14} height={14} viewBox="0 0 16 16" accessible={false}>
        <Path d="M3 8L6.5 11.5L13 4.5" stroke="#FFF" strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </Svg> : null}
    </Pressable>
    <Text style={{ ...font.body(13), ...authTypography(), color: required ? colors.danger : colors.textTertiary, flex: 1 }}>
      <Text onPress={onToggle}>{prefix}</Text>
      <Text accessibilityRole="link" style={link} onPress={() => void openLegalDocument(TERMS_URL).catch(onError)}>{terms}</Text>
      <Text onPress={onToggle}>{and}</Text>
      <Text accessibilityRole="link" style={link} onPress={() => void openLegalDocument(privacyUrl).catch(onError)}>{privacy}</Text>
    </Text>
  </View>;
}
