// 独立运行，不依赖构建产物或浏览器。时间边界使用固定样例，月度更新不改变期望。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fmtDist, fmtLight } from '../../src/format.js';
import { earthDistance, missionDistance, missionLight, positionSource, referenceFor } from '../../src/precision.js';

for (const [seconds, text] of [
  [null, '—'], [0, '0 秒'], [1.2, '1.2 秒'], [59.9, '59.9 秒'],
  [59.99, '1 分钟'], [60, '1 分钟'], [119.4, '1 分 59 秒'], [119.5, '2 分钟'],
  [719.7, '12 分钟'], [3599.4, '59 分 59 秒'], [3599.5, '1 小时'],
  [3600, '1 小时'], [7169.9, '1 小时 59 分'], [7170, '2 小时'], [86590, '24 小时 3 分'],
]) assert.equal(fmtLight(seconds), text);

const example = (id, target_body, dist_earth_km, light_time_s) => ({
  id, target_body, position: { method: 'estimated', dist_earth_km, light_time_s },
});
const tw = example('tianwen-2', 'kamooalewa', 23468981, 78.3);
assert.equal(earthDistance(tw), '约 2350 万公里');
assert.equal(missionDistance(tw, 148709038), '约 1.49 亿公里');
assert.equal(missionLight(tw), '约 1 分 20 秒');
assert.match(positionSource(tw), /小行星位置估算/);

for (const id of ['change-6', 'spektr-rg']) {
  const m = example(id, 'sel2', 1500005, 5);
  assert.equal(earthDistance(m), '约 150 万公里');
  assert.match(positionSource(m), /日地 L2 参考点/);
  assert.equal(missionLight(m), null);
}
assert.equal(missionLight(example('queqiao-1', 'eml2', 424314, 1.4)), null);
for (const id of ['dro-b', 'tiandu-1', 'tiandu-2']) {
  const m = example(id, 'moon', 379375, 1.3);
  assert.equal(earthDistance(m), '月球附近');
  assert.equal(missionLight(m), null);
  // 若将来更新为真实星历，不再按历史示意位置处理。
  m.position.method = 'horizons';
  assert.equal(referenceFor(m), null);
  assert.equal(earthDistance(m), fmtDist(379375));
  assert.equal(missionLight(m), '1.3 秒');
}

const { missions } = JSON.parse(readFileSync(new URL('../../public/data/spacecraft.json', import.meta.url)));
const original = JSON.stringify(missions);
for (const m of missions) {
  const p = m.position;
  const dist = earthDistance(m);
  const light = missionLight(m);
  if (p.method === 'horizons') {
    assert.equal(dist, fmtDist(p.dist_earth_km), m.id);
    assert.equal(light, fmtLight(p.light_time_s), m.id);
  } else {
    assert.match(dist, /^(约 |月球附近$)/, m.id);
    if (referenceFor(m)) assert.equal(light, null, m.id);
    else {
      assert.match(missionDistance(m, p.dist_sun_km), /^约 /, m.id);
      assert.match(light, /^约 /, m.id);
    }
  }
  if (light) assert.doesNotMatch(light, /(?:分 60 秒|小时 60 分)/, m.id);
}
assert.equal(JSON.stringify(missions), original);
console.log(`光行时进位、估算精度、参考点及全量 ${missions.length} 个任务的展示逻辑通过，未改变数据。`);
