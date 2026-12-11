import { nativeApplicationVersion } from 'expo-application';

export function getMarketingVersion(): string | undefined {
  return nativeApplicationVersion?.replace(/^(\d+\.\d+)\.0$/, '$1');
}
