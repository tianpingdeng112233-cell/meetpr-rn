// Run with node scripts/sync-legal-snapshot.mjs <meetpr-site checkout>.
// Use the working files (including pending edits), and record their base commit.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom'; // Already installed with jest-expo. No scripts or resource loading.

const site = process.argv[2];
if (!site) throw new Error('Usage: node scripts/sync-legal-snapshot.mjs <meetpr-site checkout>');
const siteCommit = execFileSync('git', ['-C', site, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const text = node => node.textContent.trim().replace(/\s+/g, ' ');

function snapshot(name) {
  const html = readFileSync(join(site, name, 'index.html'), 'utf8');
  const main = new JSDOM(html).window.document.querySelector('main');
  if (!main) throw new Error(`${name}: missing main`);
  main.querySelectorAll('script, style, nav, footer').forEach(node => node.remove());
  main.querySelectorAll('br').forEach(node => node.replaceWith(' '));
  const meta = main.querySelector('.meta');
  const match = meta && text(meta).match(/版本\s*(v[\d.]+).*?生效日期\s*(\d{4})\s*年\s*(\d+)\s*月\s*(\d+)\s*日/);
  if (!match || !main.querySelector('h1') || !main.querySelector('h2') || !main.querySelector('p:not(.meta)')) {
    throw new Error(`${name}: missing version, date or document body`);
  }
  // Keep the dated notice, omit the language switch.
  const [, version, year, month, day] = match;
  meta.querySelectorAll('a').forEach(node => node.remove());
  meta.textContent = text(meta).replace(/\s*·$/, '');
  const effectiveDate = [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
  const blocks = [];
  for (const node of main.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,tr')) {
    if (node.parentElement.closest('tr,li') || !text(node)) continue;
    const tag = node.localName;
    if (tag === 'tr') blocks.push({ type: 'row', cells: Array.from(node.cells, text) });
    else if (tag.startsWith('h')) blocks.push({ type: 'heading', level: Number(tag[1]), text: text(node) });
    else blocks.push({ type: tag === 'li' ? 'item' : 'paragraph', text: text(node) });
  }
  return { blocks, meta: { version, effectiveDate } };
}

function write(file, data) {
  writeFileSync(new URL(`../src/analytics/${file}.json`, import.meta.url), JSON.stringify(data, null, 2) + '\n');
}

const privacy = snapshot('privacy');
const terms = snapshot('terms');
write('privacy-cn', privacy.blocks);
write('terms-cn', terms.blocks);
write('legal-snapshot.meta', { privacy: privacy.meta, terms: terms.meta, siteCommit });
