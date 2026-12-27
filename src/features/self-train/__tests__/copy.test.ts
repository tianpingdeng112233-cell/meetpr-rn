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
