import { strings } from '../../../../specs/140-self-train/copy.json';
import { expect, test } from '@jest/globals';
import catalog from '@/i18n/catalog/RnExtras.json';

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
