// node scripts/checks/search.mjs，无需构建或联网。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { searchAtlas } from '../../src/search.js';

const { missions, bodyInfo: { bodies } } = JSON.parse(
  readFileSync(new URL('../../public/data/spacecraft.json', import.meta.url), 'utf8')
);
const ids = rows => rows.map(row => row.id);
const find = (q, filters = {}) => searchAtlas(missions, bodies, { q, ...filters });
const tasks = result => ids([...result.direct, ...result.related]);

const variants = {
  'tianwen-2': ['天问二号', '天问２号', '天问 2 号', '天问-2', 'Tianwen 2', 'TIANWEN‑2', 'TW2', '2016 HO₃'],
  'tianwen-1': ['天问1号', 'Tianwen-1', '中国 火星'],
  'change-6': ['嫦娥6号', '嫦娥六号', '嫦娥 ６', 'Chang’e-6', 'Chang e 6', 'CE-6'],
  'voyager-1': ['旅行者一号', '旅行者1号', '旅行者 1 号', 'Voyager I', 'Voyager-1'],
  'voyager-2': ['旅行者2号', 'Voyager II'],
  'queqiao-1': ['鹊桥1号', '鹊桥一号'],
  'change-4': ['玉兔2号', 'Yutu 2', 'CE4'],
  'chandrayaan-2': ['月船二号', '月船2号'],
  'hayabusa2': ['隼鸟二号', 'Hayabusa-2'],
  ace: ['ACE'],
};
for (const [id, queries] of Object.entries(variants)) {
  for (const q of queries) assert.deepEqual(tasks(find(q)), [id], q);
}
for (const q of ['木卫四', '木卫4', '卡利斯托', 'Callisto']) {
  const result = find(q);
  assert.deepEqual(ids(result.bodies), ['callisto'], q);
  assert.deepEqual(ids(result.direct), [], q);
  assert.deepEqual(ids(result.related), ['europa-clipper', 'juice'], q);
}
assert.deepEqual(ids(find('木卫二').direct), ['europa-clipper']);
assert.deepEqual(ids(find('木卫二').related), ['juice']);
assert.deepEqual(ids(find('冥王星').related), ['new-horizons']);
assert.deepEqual(ids(find('嫦娥4号').direct), ['change-4']);
assert.deepEqual(ids(find('嫦娥4号').related), ['queqiao-2']);
assert.deepEqual(ids(find('2016HO₃').bodies), ['kamooalewa']);
assert.deepEqual(ids(find('日地L2').bodies), ['sel2']);
assert.deepEqual(ids(find('ACE').bodies), []);
assert.deepEqual(tasks(find('ESA')), ids(missions.filter(m => m.agency.includes('ESA'))));
assert.deepEqual(tasks(find('中国')), ids(missions.filter(m => m.agency.some(a => a === 'CNSA' || a === 'CAS'))));
assert.deepEqual(tasks(find('木卫四', { agency: 'ESA' })), ['juice']);
assert.deepEqual(tasks(find('木卫四', { group: '火星' })), []);
assert.deepEqual(tasks(find('天问2号', { agency: 'NASA' })), []);
assert.deepEqual(tasks(find('嫦娥6号', { agency: 'CNSA', group: '日地L2', status: 'uncertain' })), ['change-6']);
assert.deepEqual(tasks(find('', { status: 'estimated' })), ids(missions.filter(m => m.position.method !== 'horizons')));
for (const q of ['不存在的任务', '天问 9', 'Voyager 3', '---']) assert.deepEqual(tasks(find(q)), [], q);
assert.deepEqual(tasks(find('  ')), ids(missions));
assert.deepEqual(ids(find('').bodies), ids(bodies));

// 每个显示名都能找到自身，直接命中和关联分组不重复。
for (const item of missions) {
  for (const q of [item.name_zh, item.name_en]) {
    const result = find(q);
    assert.ok(ids(result.direct).includes(item.id), q);
    assert.equal(new Set(tasks(result)).size, tasks(result).length, q);
  }
}
for (const body of bodies) {
  for (const q of [body.name_zh, body.name_en]) {
    assert.ok(ids(find(q).bodies).includes(body.id), q);
  }
}
console.log(`检索通过：${missions.length} 项任务、${bodies.length} 张天体卡中英文名，${Object.values(variants).flat().length} 种别名写法，关联去重和组合筛选。`);
