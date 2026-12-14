import { Linking } from 'react-native';
import { openBrowserAsync } from 'expo-web-browser';
import { BUILD_TRACK } from '@/config/build-track';

// 隐私政策 v2.2 生效日（meetpr-site#21）；已于 2026-12-12 部署生效；若再改版须同步改这里与 iOS（AnalyticsRootModifier 旁的版本常量）
export const LEGAL_VERSION = '2026-12-12';
export function legalDocuments(track: typeof BUILD_TRACK) {
  return track === 'china'
    ? { terms: 'https://meetpr.cn/terms/', privacy: 'https://meetpr.cn/privacy/' }
    : { terms: 'https://meetpr.app/terms', privacy: 'https://meetpr.app/privacy' };
}
export const { privacy: PRIVACY_POLICY_URL, terms: TERMS_URL } = legalDocuments(BUILD_TRACK);

export function openLegalDocument(url: string) {
  return BUILD_TRACK === 'china' ? openBrowserAsync(url) : Linking.openURL(url);
}

export function shouldShowPrivacyNotice({
  authenticated, acceptedCurrentVersion, demo,
}: {
  authenticated: boolean;
  acceptedCurrentVersion: boolean;
  demo: boolean;
}): boolean {
  return authenticated && !demo && !acceptedCurrentVersion;
}
