import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { checkCatalogue } from './scripts/mission-images.mjs';

const read = path => readFileSync(new URL('./public/' + path, import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

export default defineConfig(({ command }) => {
  const build = command === 'build';
  const version = path => build ? path + '?v=' + hash(read(path)) : path;
  const images = JSON.parse(read('data/images.json'));
  const map = JSON.parse(read('data/spacecraft.json'));
  if (build) checkCatalogue(map.missions, images);
  for (const image of Object.values(images)) {
    if (build) {
      const src = statSync(new URL('./' + image.original, import.meta.url));
      if (!src.isFile() || !src.size) throw Error('无效原图 ' + image.original);
    }
    // 原图路径、题材与裁切坐标仅供本地制图和出处核验。
    delete image.original;
    delete image.subject;
    delete image.crop;
    image.thumb = version(image.thumb);
    image.md = version(image.md);
  }
  const textures = {};
  for (const dir of ['', 'sm/']) {
    for (const name of readdirSync(new URL('./public/textures/' + dir, import.meta.url))) {
      if (name.endsWith('.webp')) textures[dir + name] = './' + version('textures/' + dir + name);
    }
  }

  // Keep both public JSON paths intact. Only the entry references this data version,
  // so an ephemeris update alone doesn't invalidate the Three.js bundle.
  const startup = readFileSync(new URL('./src/startup.js', import.meta.url), 'utf8');
  // 首帧需要全部位置、轨迹和检索字段。详情字段按原顺序分离，数据源不变。
  function separate(rows, keep) {
    return rows.map(row => {
      const extra = { id: row.id };
      for (const key of Object.keys(row)) {
        if (keep.includes(key)) continue;
        extra[key] = row[key];
        delete row[key];
      }
      return extra;
    });
  }
  const details = {
    generatedAt: map.generatedAt,
    missions: separate(map.missions, ['id', 'name_zh', 'name_en', 'agency', 'system', 'position',
      'target_body', 'target_zh', 'phase_zh', 'group', 'status', 'launch_mass_kg']),
    bodyInfo: { bodies: separate(map.bodyInfo.bodies, ['id', 'name_zh', 'name_en', 'type', 'type_zh',
      'swatch', 'tint', 'summary_zh', 'parent']) },
  };
  const asset = (name, data) => {
    const source = gzipSync(JSON.stringify(data), { level: 9 });
    return { type: 'asset', fileName: 'assets/' + name + '-' + hash(source) + '.gz', source };
  };
  const packs = build ? [asset('spacecraft', map), asset('details', details)] : [];
  return {
    base: './',
    define: { __ATLAS_IMAGES__: JSON.stringify(images), __ATLAS_TEXTURES__: JSON.stringify(textures) },
    plugins: [{
      name: 'atlas-data',
      buildStart() {
        for (const pack of packs) this.emitFile(pack);
      },
      transformIndexHtml(html) {
        const entry = html.replace('/* 载入入口 */', () => startup);
        if (!build) return entry;
        const counts = [map.missions.length, map.bodyInfo.bodies.length].join();
        return entry.replace('data-pack=""', `data-pack="./${packs[0].fileName}" data-details="./${packs[1].fileName}" data-version="${map.generatedAt}" data-counts="${counts}"`)
          .replace('rel="stylesheet"', 'rel="stylesheet" media="print" fetchpriority="high" onload="this.onload=null;this.media=\'all\';atlasLoader.cssReady()"')
          .replaceAll('./atlas.svg', './' + version('atlas.svg'));
      },
    }],
    build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
    server: { host: true, port: 5173 },
  };
});
