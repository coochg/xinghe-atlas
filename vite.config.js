import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const read = path => readFileSync(new URL('./public/' + path, import.meta.url));
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

export default defineConfig(({ command }) => {
  const build = command === 'build';
  const version = path => build ? path + '?v=' + hash(read(path)) : path;
  const images = JSON.parse(read('data/images.json'));
  for (const image of Object.values(images)) {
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
  const packed = build && gzipSync(JSON.stringify(JSON.parse(read('data/spacecraft.json'))), { level: 9 });
  const fileName = build && 'assets/spacecraft-' + hash(packed) + '.gz';
  return {
    base: './',
    define: { __ATLAS_IMAGES__: JSON.stringify(images), __ATLAS_TEXTURES__: JSON.stringify(textures) },
    plugins: [{
      name: 'atlas-data',
      apply: 'build',
      buildStart() {
        this.emitFile({ type: 'asset', fileName, source: packed });
      },
      transformIndexHtml(html) {
        return html.replace('data-pack=""', `data-pack="./${fileName}"`)
          .replaceAll('./atlas.svg', './' + version('atlas.svg'));
      },
    }],
    build: { outDir: 'dist', chunkSizeWarningLimit: 1200 },
    server: { host: true, port: 5173 },
  };
});
