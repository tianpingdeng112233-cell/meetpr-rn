import { Linking } from 'react-native';
import { openGlobalBrowser } from '../../modules/global-browser';
import { BUILD_TRACK } from '@/config/build-track';

// Android 同意版本的唯一来源。v2.4 正式生效日，与 iOS currentNoticeVersion 同步。
export const LEGAL_VERSION = '2026-12-15';
export function legalDocuments(track: typeof BUILD_TRACK) {
  return track === 'china'
    ? { terms: 'https://meetpr.cn/terms/', privacy: 'https://meetpr.cn/privacy/' }
    : { terms: 'https://meetpr.app/terms', privacy: 'https://meetpr.app/privacy' };
}
export const { privacy: PRIVACY_POLICY_URL, terms: TERMS_URL } = legalDocuments(BUILD_TRACK);

export async function openWebPage(url: string) {
  if (BUILD_TRACK === 'global') return openGlobalBrowser(url);
  // Analytics imports the consent version even when navigation isn't mounted.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { router } = require('expo-router') as typeof import('expo-router');
  router.push({ pathname: '/web', params: { url } });
}

export function openLegalDocument(url: string) {
  return BUILD_TRACK === 'china' ? openWebPage(url) : Linking.openURL(url);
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
