// 在项目根目录执行。仅离线读取原图、清单及已有构建，解码写入临时目录。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkCatalogue, isHandPicked } from '../mission-images.mjs';

const read = file => fs.readFileSync(file);
const { missions } = JSON.parse(read('data/missions.json'));
const images = JSON.parse(read('public/data/images.json'));
const credits = read('CREDITS.md').toString().split('\n');
checkCatalogue(missions, images);
assert.equal(missions.length, 51);
assert.deepEqual(JSON.parse(read('dist/data/images.json')), images);
assert.deepEqual(JSON.parse(read('dist/data/spacecraft.json')).missions.map(m => m.id), missions.map(m => m.id));

// 锁定手选原件，防止徽标、图表等同名替换。中国十项另由 data.mjs 核对。
const originals = {
  ace: 'e5ddad9a68e7f0081f86f5e124112bce344393efc38a5033fd867a966a5d02c4',
  'aditya-l1': '131879841405cb90d25244ea4d9a6804be89ae136b10d9663aaba3ca44638907',
  'chandrayaan-2': '06cc36b5fe9b08d5ccfa649eb3866ba183b27f9058b07699842f84db0cd51953',
  danuri: 'f6df838673963f2119866e28474a1bd91ba2dc83d545dc3a1f5caa896c615cc6',
  'emirates-hope': 'eae509cbb01ec1e62ad71f09dc00c630ce3cb1bceaedf5af1316e1435a613e57',
  'exomars-tgo': '226eca9c35c99253f0d974078e3e38624902907b0b20fee27f29db3f420dd1d0',
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-images-'));
function decode(file) {
  // 每次读完删除临时 PNG。sips 按内容识别旧版 .jpg 中的 GIF。
  const png = path.join(dir, path.basename(file) + '.png');
  if (file.endsWith('.webp')) {
    const b = read(file);
    assert.equal(b.toString('ascii', 0, 4), 'RIFF', file);
    assert.equal(b.readUInt32LE(4) + 8, b.length, file);
    assert.equal(b.toString('ascii', 8, 12), 'WEBP', file);
    execFileSync('dwebp', ['-quiet', file, '-o', png]);
  } else {
    execFileSync('sips', ['-s', 'format', 'png', file, '--out', png]);
  }
  const buf = read(png);
  fs.unlinkSync(png);
  assert.equal(buf.toString('ascii', 12, 16), 'IHDR', file);
  const dims = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  assert.ok(dims.every(n => n > 0), file);
  return dims;
}

try {
  let pinned = 0;
  for (const m of missions) {
    const { id } = m, img = images[id];
    const rows = credits.filter(line => line.startsWith('| ' + id + ' |'));
    assert.equal(rows.length, 1, id + ' 署名表缺项或重复');
    for (const key of ['credit', 'original', 'source', 'license', ...(img.licenseUrl ? ['licenseUrl'] : [])]) {
      assert.ok(rows[0].includes(img[key]), id + ' 署名表不一致 ' + key);
    }
    assert.equal(new URL(img.source).protocol, 'https:', id);
    if (isHandPicked(m, img)) {
      assert.ok(isHandPicked(m, undefined), id + ' 缺记录时须禁止自动覆盖');
      pinned++;
    }
    if (originals[id]) {
      assert.equal(createHash('sha256').update(read(img.original)).digest('hex'), originals[id], id);
      const kind = ['ace', 'exomars-tgo'].includes(id) ? '效果图' : '实拍';
      for (const text of [img.subject, img.caption]) assert.ok(text.includes(kind), id);
      assert.equal(img.license, id === 'exomars-tgo' ? 'ESA Standard Licence' : '未核实开放许可', id);
    }
    const [ow, oh] = decode(img.original);
    const sizes = [];
    for (const size of ['thumb', 'md']) {
      const file = img[size];
      assert.ok(read('public/' + file).equals(read('dist/' + file)), '构建图不同 ' + file);
      const [w, h] = decode('public/' + file);
      const [x, y, cw, ch] = img.crop?.[size] ?? [0, 0, ow, oh];
      assert.ok(x >= 0 && y >= 0 && x + cw <= ow && y + ch <= oh, '裁切越界 ' + file);
      assert.equal(w, Math.min(size === 'thumb' ? 160 : 900, cw), file);
      assert.ok(Math.abs(h - w * ch / cw) <= 1, '比例错误 ' + file);
      if (originals[id] && size === 'thumb') assert.equal(h, 160, file);
      sizes.push(w + '×' + h);
    }
    console.log(id, ow + '×' + oh, ...sizes);
  }
  assert.equal(pinned, 16);
  console.log('通过', missions.length, '项原图、缩略图、详情图均可解码，构建图片逐字节一致，手选保护', pinned, '项');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
