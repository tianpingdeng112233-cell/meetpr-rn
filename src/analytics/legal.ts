import { Linking } from 'react-native';
import { openBrowserAsync } from 'expo-web-browser';
import { BUILD_TRACK } from '@/config/build-track';

// Android 同意版本的唯一来源。保留候选值，等 Claude 主会话通知 v2.4 正式生效日后，
// 仅在这里替换为 YYYY-MM-DD，并与 iOS 的 currentNoticeVersion 对照。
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
