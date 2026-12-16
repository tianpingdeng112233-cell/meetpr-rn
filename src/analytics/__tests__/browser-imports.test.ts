import { expect, test } from '@jest/globals';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

test('only Google OAuth may import expo-web-browser in src', () => {
  const offenders = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(path =>
    /\.[cm]?[jt]sx?$/.test(path) && !path.split('/').includes('__tests__') &&
    path !== 'features/auth/google-oauth.ts' &&
    /['"]expo-web-browser(?:\/[^'"]*)?['"]/.test(readFileSync(join('src', path), 'utf8')));
  expect(offenders).toEqual([]);
});
