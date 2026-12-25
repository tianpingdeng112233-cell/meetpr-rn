import type { ConfigContext, ExpoConfig } from 'expo/config';
import { getAndroidBuildConfig } from './plugins/build-track';
import { extraProguardRules, parseChannel } from './plugins/with-distribution-channel';

// RN can resolve these families directly from Android assets before consent.
const startupFonts = [
  './node_modules/@expo-google-fonts/archivo/800ExtraBold/Archivo_800ExtraBold.ttf',
  './node_modules/@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf',
  './node_modules/@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf',
];

export default ({ config }: ConfigContext): ExpoConfig => {
  const store = parseChannel(process.env.EXPO_PUBLIC_ANDROID_CHANNEL) === 'store';
  const china = process.env.EXPO_PUBLIC_BUILD_TRACK === 'china';
  const clientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim();
  const prefix = clientId?.match(/^([\w-]+)\.apps\.googleusercontent\.com$/)?.[1];
  const schemes = typeof config.scheme === 'string' ? [config.scheme] : config.scheme ?? [];
  return {
    ...config,
    name: config.name ?? 'MeetPR',
    slug: config.slug ?? 'meetpr',
    android: { ...config.android, ...getAndroidBuildConfig(process.env.EXPO_PUBLIC_BUILD_TRACK) },
    scheme: !china && prefix ? [...schemes, `com.googleusercontent.apps.${prefix}`] : schemes,
    plugins: [
      ...(config.plugins ?? []).filter(plugin => !china || !Array.isArray(plugin) || plugin[0] !== 'expo-media-library'),
      ...(china ? ['./plugins/with-cn-permissions', ['expo-font', { android: { fonts: startupFonts } }] as [string, object]] : []),
      ['expo-build-properties', { android: { usesCleartextTraffic: china, ...(store ? { extraProguardRules } : {}) } }],
      './plugins/with-brand-accent',
      './plugins/with-release-signing',
      ...(store ? ['./plugins/with-distribution-channel'] : []),
    ],
  };
};
