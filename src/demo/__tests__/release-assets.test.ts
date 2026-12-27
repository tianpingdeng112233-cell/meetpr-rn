import { expect, test } from '@jest/globals';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

test('fix1 release entry points gate coached history, catalog and video behind the Expo demo flag', () => {
  const root = join(__dirname, '../..');
  const references: string[] = [];
  for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || file.includes('__tests__')) continue;
    const source = readFileSync(join(root, file), 'utf8');
    for (const match of source.matchAll(/(?:from\s+|require\(|import\(?\s*)['"][^'"]*\/(coached-history|coached-exercises\.json|base\.mp4)['"]/g)) {
      const guard = source.slice(0, match.index).trimEnd();
      if (guard.endsWith('typeof')) continue;
      const gated = match[0].startsWith('require(') && /process\.env\.EXPO_PUBLIC_DEMO_MODE === '1'\s*\?$/.test(guard);
      references.push([file, match[1], gated ? 'gated' : 'direct'].join(' '));
    }
  }
  expect(references.sort()).toEqual([
    'demo/coached-history.ts coached-exercises.json direct',
    'demo/seed.ts coached-history gated',
    'demo/uploads.ts base.mp4 gated',
  ]);
});
