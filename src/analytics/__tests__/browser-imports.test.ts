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

const sources = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter(path => /\.[cm]?[jt]sx?$/.test(path) && !path.split('/').includes('__tests__'))
  .map(path => ({ path, code: readFileSync(join('src', path), 'utf8') }));

test('there is no programmatic clipboard read in src', () => {
  expect(sources.filter(({ code }) => /\bgetStringAsync\b/.test(code)).map(file => file.path)).toEqual([]);
});

test('only Global legal links and direct-channel update downloads use Linking.openURL', () => {
  // Both update flows are disabled in store builds. Keep even new calls in these files visible.
  const calls = sources.flatMap(({ path, code }) =>
    [...code.matchAll(/Linking\.openURL\(([^)]+)\)/g)].map(match => [path, match[1]]));
  expect(calls.sort()).toEqual([
    ['analytics/legal.ts', 'url'],
    ['features/updates/AndroidUpdateSession.tsx', 'release.downloadUrl'],
    ['features/updates/MinimumVersionGate.tsx', "'https://dl.meetpr.cn'"],
  ]);
});

test('expo-sharing cannot be imported by CN code in src', () => {
  expect(sources.filter(({ code }) => /['"]expo-sharing(?:\/[^'"]*)?['"]/.test(code)).map(file => file.path)).toEqual([]);
});
