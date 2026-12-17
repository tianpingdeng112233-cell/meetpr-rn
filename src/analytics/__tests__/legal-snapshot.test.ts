import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test.each(['privacy', 'terms'])('%s snapshot contains structured text and the advertised version and date', name => {
  const read = (file: string) => JSON.parse(readFileSync(join(__dirname, '..', file + '.json'), 'utf8'));
  const blocks: { type: string; text?: string; level?: number; cells?: string[] }[] = read(name + '-cn');
  expect(blocks.some(b => b.type === 'heading' && b.level === 1 && b.text)).toBe(true);
  expect(blocks.some(b => b.type === 'heading' && b.level === 2 && b.text)).toBe(true);
  const paragraphs = blocks.filter(b => b.type === 'paragraph' && b.text);
  expect(paragraphs.length).toBeGreaterThan(1);
  expect(blocks.some(b => b.type === 'item' && b.text)).toBe(true);
  if (name === 'privacy') expect(blocks.some(b => b.type === 'row' && b.cells?.length === 2)).toBe(true);
  const meta = read('legal-snapshot.meta');
  expect(meta.siteCommit).toMatch(/^[a-f0-9]{40}$/);
  const { version, effectiveDate } = meta[name];
  expect(version).toMatch(/^v\d+\.\d+$/);
  expect(effectiveDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const [year, month, day] = effectiveDate.split('-').map(Number);
  expect(paragraphs[0].text).toContain(`版本 ${version} · 生效日期 ${year} 年 ${month} 月 ${day} 日`);
});
