import { expect, jest, test } from '@jest/globals';
import { transformFileSync, transformSync } from '@babel/core';
import catalog from '@/i18n/catalog/RnExtras.json';
import { constantFoldingPlugin, inlinePlugin } from 'metro-transform-plugins';

// Exercise Expo's production env substitution and Metro's dependency pruning
// on the session entry only. No Android build or bundle required.
test.each<[string | undefined, string | undefined, boolean]>([
  [undefined, undefined, false],
  ['0', 'regular', false],
  ['1', 'regular', true],
  [undefined, 'new', false],
  [undefined, '0', false],
])('session demo dependency with mode=%s and persona=%s', (mode, persona, included) => {
  const env = { ...process.env };
  delete env.EXPO_PUBLIC_DEMO_MODE;
  delete env.EXPO_PUBLIC_DEMO_SELF_TRAIN;
  if (mode) env.EXPO_PUBLIC_DEMO_MODE = mode;
  if (persona) env.EXPO_PUBLIC_DEMO_SELF_TRAIN = persona;
  const replacement = jest.replaceProperty(process, 'env', env);
  try {
    const options = { configFile: false, babelrc: false } as const;
    const caller = { name: 'metro', platform: 'android', isDev: false };
    const session = transformFileSync(require.resolve('../Session'), {
      ...options,
      caller,
      presets: ['babel-preset-expo'],
    });
    const inlined = transformSync(session!.code!, {
      ...options,
      plugins: [[inlinePlugin, { dev: false, platform: 'android', isWrapped: false, inlinePlatform: true }]],
    });
    const output = transformSync(inlined!.code!, { ...options, plugins: [constantFoldingPlugin] });
    expect(/['"]\.\/demo['"]/.test(output!.code!)).toBe(included);
  } finally {
    replacement.restore();
  }
});

test('demo exercise fixtures stay out of the shared translation catalog', () => {
  expect(Object.keys(catalog).filter((key) => key.startsWith('self.exercise.'))).toEqual([]);
});
