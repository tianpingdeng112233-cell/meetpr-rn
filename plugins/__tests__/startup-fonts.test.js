import { expect, test } from '@jest/globals';
import { existsSync } from 'node:fs';
import config from '../../app.config';

test.each(['china', 'global'])('%s prebuild embeds startup fonts only on CN', track => {
  const previous = process.env.EXPO_PUBLIC_BUILD_TRACK;
  try {
    process.env.EXPO_PUBLIC_BUILD_TRACK = track;
    const plugins = config({ config: {} }).plugins;
    const fonts = plugins?.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-font');
    if (track === 'global') return expect(fonts).toBeUndefined();
    expect(fonts).toBeDefined();
    const files = fonts[1].android.fonts;
    for (const name of ['Archivo_800ExtraBold', 'IBMPlexSans_400Regular', 'IBMPlexSans_600SemiBold']) {
      const file = files.find(path => path.endsWith('/' + name + '.ttf'));
      expect(file && existsSync(file)).toBe(true);
    }
  } finally {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_BUILD_TRACK;
    else process.env.EXPO_PUBLIC_BUILD_TRACK = previous;
  }
});
