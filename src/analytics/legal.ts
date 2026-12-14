import { Linking } from 'react-native';
import { openBrowserAsync } from 'expo-web-browser';
import { BUILD_TRACK } from '@/config/build-track';

// 官网隐私政策 v2.3 生效日（meetpr-site #23）。改版时与 iOS 同步核对。
export const LEGAL_VERSION = '2026-12-14';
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
