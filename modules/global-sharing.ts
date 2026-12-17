import { BUILD_TRACK } from '../src/config/build-track';

export async function shareGlobalCsv(uri: string, dialogTitle: string) {
  if (BUILD_TRACK !== 'global') return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable');
  await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle });
}
