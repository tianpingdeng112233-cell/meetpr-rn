import { BUILD_TRACK } from '../src/config/build-track';

// Preserve Custom Tabs for Global settings, About and suspended-account support only.
export async function openGlobalBrowser(url: string) {
  if (BUILD_TRACK !== 'global') return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openBrowserAsync } = require('expo-web-browser') as typeof import('expo-web-browser');
  await openBrowserAsync(url);
}
