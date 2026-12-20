#!/usr/bin/env node
// Build the WebP files the site actually loads. Originals stay in assets/, outside dist:
//   assets/img-src/<id>.*      -> public/img/thumb/<id>.webp  ~160 px wide, list thumbnails (lazy-loaded)
//                              -> public/img/md/<id>.webp     ~900 px wide, detail-view hero
//   assets/textures-src/*.jpg  -> public/textures/*.webp      planet / sky maps (same size, ~4x smaller)
// Needs `cwebp` (brew install webp). The generated files are committed, so `npm run build` does not need it.
//   npm run webp                     -> build missing / outdated variants
//   node scripts/webp.mjs --force    -> rebuild all
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const JSON_PATH = path.join(ROOT, 'public/data/images.json');
const SIZES = { thumb: [160, 72], md: [900, 78] }; // [max width px, webp quality]

// cwebp reads PNG/JPEG/TIFF only; anything else (e.g. a GIF saved as .jpg) is converted to PNG by sips first.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xinghe-thumbs-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
function readable(src) {
  const fmt = execFileSync('sips', ['-g', 'format', src], { encoding: 'utf8' }).match(/format: (\w+)/)?.[1];
  if (['jpeg', 'png', 'tiff'].includes(fmt)) return src;
  const png = path.join(tmp, path.basename(src) + '.png');
  if (!fs.existsSync(png)) execFileSync('sips', ['-s', 'format', 'png', src, '--out', png], { stdio: 'ignore' });
  return png;
}

export function buildVariants(force = process.argv.includes('--force')) {
  const images = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
  for (const [id, img] of Object.entries(images)) {
    const src = path.join(ROOT, img.original);
    if (!fs.existsSync(src)) { console.log(`! ${id}: missing ${img.original}`); continue; }
    const width = Number(execFileSync('sips', ['-g', 'pixelWidth', src], { encoding: 'utf8' }).match(/pixelWidth: (\d+)/)?.[1] ?? 0);
    for (const [kind, [max, q]] of Object.entries(SIZES)) {
      const rel = `img/${kind}/${id}.webp`, out = path.join(ROOT, 'public', rel);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      if (force || !fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(src).mtimeMs) {
        const resize = width > max ? ['-resize', String(max), '0'] : [];
        execFileSync('cwebp', ['-quiet', '-q', String(q), '-alpha_q', '85', '-m', '6', ...resize, readable(src), '-o', out]);
      }
      img[kind] = rel;
    }
    img.model = /\.png$/i.test(img.original); // transparent cut-out renders → shown "contain"
  }
  fs.writeFileSync(JSON_PATH, JSON.stringify(images, null, 1));
  const texSrc = path.join(ROOT, 'assets/textures-src'), texOut = path.join(ROOT, 'public/textures');
  fs.mkdirSync(texOut, { recursive: true });
  for (const f of fs.readdirSync(texSrc).filter((f) => /\.(jpe?g|png)$/i.test(f))) {
    const src = path.join(texSrc, f), out = path.join(texOut, f.replace(/\.\w+$/, '.webp'));
    if (force || !fs.existsSync(out) || fs.statSync(out).mtimeMs < fs.statSync(src).mtimeMs)
      execFileSync('cwebp', ['-quiet', '-q', '80', '-m', '6', src, '-o', out]);
    // half-size copies for phones (materials.js picks textures/sm/ at ≤ 820 px)
    const sm = path.join(texOut, 'sm', path.basename(out)), w = Number(execFileSync('sips', ['-g', 'pixelWidth', src], { encoding: 'utf8' }).match(/pixelWidth: (\d+)/)?.[1] ?? 0);
    fs.mkdirSync(path.dirname(sm), { recursive: true });
    if (force || !fs.existsSync(sm) || fs.statSync(sm).mtimeMs < fs.statSync(src).mtimeMs)
      execFileSync('cwebp', ['-quiet', '-q', '78', '-m', '6', '-resize', String(Math.round(w / 2)), '0', src, '-o', sm]);
  }
  const total = (dir) => fs.readdirSync(dir).reduce((s, f) => s + (fs.statSync(path.join(dir, f)).isFile() ? fs.statSync(path.join(dir, f)).size : 0), 0);
  const kb = (d) => `${(total(path.join(ROOT, d)) / 1024).toFixed(0)} KB`;
  console.log(`thumb ${kb('public/img/thumb')} · md ${kb('public/img/md')} · textures ${kb('public/textures')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildVariants();
