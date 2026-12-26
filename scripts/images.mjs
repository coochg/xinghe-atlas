#!/usr/bin/env node
// Fetch images for missions without a hand-picked source.
// Only images whose Commons licence is Public Domain, CC0, CC BY or CC BY-SA are kept;
// an incomplete catalogue will fail the build.
// Originals go to assets/img-src/ (not shipped); scripts/webp.mjs then builds the small WebP
// variants in public/img/ that the site loads.
//   node scripts/images.mjs          -> fetch missing images
//   node scripts/images.mjs --force  -> refresh automatic entries only
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildVariants } from './webp.mjs';
import { isHandPicked } from './mission-images.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'deep-space-atlas/1.0 (static educational site; image licence check)';
const FORCE = process.argv.includes('--force');
const OK_LICENSE = /^(public domain|pd|cc0|cc[- ]by(-sa)?[- ]?\d)/i;
const OUT_JSON = path.join(ROOT, 'public/data/images.json');
const IMG_DIR = path.join(ROOT, 'assets/img-src');

const api = async (host, params) => {
  const u = `https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', origin: '*', ...params });
  for (let i = 0; i < 4; i++) {
    const r = await fetch(u, { headers: { 'User-Agent': UA } });
    const t = await r.text();
    try { return JSON.parse(t); } catch { await sleep(4000 * (i + 1)); } // rate limited -> back off
  }
  throw new Error('Wikimedia API rate limit');
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (h) => String(h ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

const { missions } = JSON.parse(await fs.readFile(path.join(ROOT, 'data/missions.json'), 'utf8'));
const out = JSON.parse(await fs.readFile(OUT_JSON, 'utf8'));
// 即使记录误删，也不能用自动搜索结果顶替人工选图。
const pinned = new Set(missions.filter(m => isHandPicked(m, out[m.id])).map(m => m.id));
for (const id of pinned) {
  if (!out[id]?.original) throw Error('缺少手选图记录 ' + id);
  await fs.access(path.join(ROOT, out[id].original));
}
await fs.mkdir(IMG_DIR, { recursive: true });

for (const m of missions) {
  if (pinned.has(m.id)) continue;
  if (!m.wiki) { console.log(`- ${m.id}: no wiki title, placeholder`); continue; }
  if (out[m.id] && !FORCE) { console.log(`= ${m.id}: cached`); continue; }
  try {
    const pi = await api('en.wikipedia.org', { action: 'query', prop: 'pageimages', piprop: 'name', titles: m.wiki, redirects: 1 });
    const page = Object.values(pi.query.pages)[0];
    if (!page.pageimage) { console.log(`- ${m.id}: no page image`); continue; }
    const file = `File:${page.pageimage}`;
    const ii = await api('commons.wikimedia.org', { action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: 900, titles: file });
    const info = Object.values(ii.query.pages)[0]?.imageinfo?.[0];
    if (!info) { console.log(`- ${m.id}: image not on Commons (likely non-free), placeholder`); continue; }
    const md = info.extmetadata ?? {};
    const lic = strip(md.LicenseShortName?.value);
    if (!OK_LICENSE.test(lic)) { console.log(`- ${m.id}: licence "${lic}" not accepted, placeholder`); continue; }
    const url = info.thumburl ?? info.url;
    const ext = (url.match(/\.(jpe?g|png|webp)(?:$|\?)/i)?.[1] ?? 'jpg').toLowerCase();
    const buf = Buffer.from(await (await fetch(url, { headers: { 'User-Agent': UA } })).arrayBuffer());
    const fname = `assets/img-src/${m.id}.${ext}`;
    await fs.writeFile(path.join(ROOT, fname), buf);
    out[m.id] = { original: fname, license: lic, credit: strip(md.Artist?.value).slice(0, 120) || 'Wikimedia Commons', source: info.descriptionurl };
    console.log(`+ ${m.id}: ${lic} (${(buf.length / 1024).toFixed(0)} KB)`);
  } catch (e) { console.log(`! ${m.id}: ${e.message}`); }
  await sleep(1500);
}
await fs.writeFile(OUT_JSON, JSON.stringify(out, null, 1));
buildVariants(FORCE, pinned);
console.log(`\n${Object.keys(out).length} mission images → public/data/images.json`);
