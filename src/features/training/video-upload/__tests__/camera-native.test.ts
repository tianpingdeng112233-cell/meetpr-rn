import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

test('Expo Camera defaults to the prebuilt artifact unless CN requests a source build', () => {
  const selector = readFileSync('node_modules/expo-camera/android/shouldUsePublication.groovy', 'utf8');
  expect(selector).toContain('return providers.gradleProperty("meetpr.cameraFromSource").getOrElse("false") != "true"');
});
