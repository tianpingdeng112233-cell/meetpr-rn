import { openBrowserAsync } from 'expo-web-browser';
import { BUILD_TRACK } from '../src/config/build-track';

// Preserve Custom Tabs for Global settings, About and suspended-account support only.
export async function openGlobalBrowser(url: string) {
  if (BUILD_TRACK === 'global') await openBrowserAsync(url);
}
