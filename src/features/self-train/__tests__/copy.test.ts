import { strings } from '../../../../specs/140-self-train/copy.json';
import { expect, test } from '@jest/globals';
import catalog from '@/i18n/catalog/RnExtras.json';
import traditional from '@/i18n/generated/zh-Hant.json';

test('picker, calendar modes and feedback use shared translations only', () => {
  const keys = Object.keys(catalog);
  for (const name of [
    'picker.title',
    'history.names',
    'history.moves',
    'history.detail',
    'history.list',
    'history.today',
    'history.close',
    'profile.feedback',
  ]) {
    expect(keys).toContain(name);
    expect(keys.includes('self.' + name)).toBe(false);
  }
  expect(keys.filter((key) => key.startsWith('self.picker.'))).toEqual([]);
});

test('album playback and the invite page use shared strings', () => {
  for (const key of ['mode.noCoach', 'video.watch', 'video.gone', 'video.needAccess'] as const) {
    expect(catalog).toHaveProperty(['self.' + key], strings[key]);
  }
});

test('self-training copy never mentions a coach outside the mode switch', () => {
  const texts = Object.entries(catalog).filter(([key]) => key.startsWith('self.') && !key.startsWith('self.mode.'))
    .flatMap(([key, value]) => [JSON.stringify(value), (traditional as Record<string, string>)[key] ?? ''].map(text => key + ' ' + text));
  expect(texts.length).toBeGreaterThan(200);
  expect(texts.filter(text => /教练|教練|\bcoach/i.test(text))).toEqual([]);
});
