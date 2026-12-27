import { defineConfig } from 'vite';
import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { checkCatalogue } from './scripts/mission-images.mjs';

const read = path => readFileSync(new URL('./public/' + path, import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

// 只在传输包里压缩平滑的轨迹。与 sync.mjs 一致，日心坐标以 10⁻⁷ AU 为单位，
// 地心坐标以 km 为单位。五阶差分大多是小整数，能让 gzip 更有效，不删减采样点。
export function packTrail(key, points) {
  if ((key !== 'trail' && key !== 'geoTrail') || !Array.isArray(points) || points.length < 6) return points;
  const scale = key === 'trail' ? 1e7 : 1;
  const d5 = [];
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 3) return points;
    for (const x of point) {
      const n = Math.round(x * scale);
      // 五轮差分至多扩大 32 倍。更高精度或超范围的未来数据自动保留原坐标。
      if (!Number.isSafeInteger(n * 32) || n / scale !== x) return points;
      d5.push(n);
    }
  }
  for (let pass = 1; pass <= 5; pass++) {
    for (let i = d5.length - 1; i >= pass * 3; i--) d5[i] -= d5[i - 3];
  }
  return { d5 };
}

// 此函数同时内联到入口，须自包含。损坏的轨迹由启动脚本回退到原始 JSON。
export function restoreTrails(data) {
  for (const row of [...Object.values(data.small || {}), ...data.missions.map(m => m.position)]) {
    for (const key of ['trail', 'geoTrail']) {
      const path = row[key];
      if (path == null || Array.isArray(path)) continue;
      const v = path.d5;
      if (!Array.isArray(v) || v.length < 18 || v.length % 3 || !v.every(Number.isSafeInteger))
        throw Error('轨迹格式错误');
      for (let pass = 5; pass > 0; pass--) {
        for (let i = pass * 3; i < v.length; i++) v[i] += v[i - 3];
      }
      if (!v.every(Number.isSafeInteger)) throw Error('轨迹数值异常');
      const scale = key === 'trail' ? 1e7 : 1;
      row[key] = [];
      for (let i = 0; i < v.length; i += 3) row[key].push([v[i] / scale, v[i + 1] / scale, v[i + 2] / scale]);
    }
  }
  return data;
}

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
  const startup = readFileSync(new URL('./src/startup.js', import.meta.url), 'utf8')
    .replace('/* 轨迹解码器 */', () => 'const restoreTrails = ' + restoreTrails.toString() + ';');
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
    const json = JSON.stringify(data, name === 'spacecraft' ? packTrail : null);
    if (name === 'spacecraft') deepStrictEqual(restoreTrails(JSON.parse(json)), data, '轨迹压缩往返校验失败');
    const source = gzipSync(json, { level: 9 });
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
          // 图标不足 0.5 KB。导航栏与 favicon 共用，免去两个独立的请求。
          .replaceAll('./atlas.svg', 'data:image/svg+xml;base64,' + read('atlas.svg').toString('base64'));
      },
    }],
    build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
    server: { host: true, port: 5173 },
  };
});
