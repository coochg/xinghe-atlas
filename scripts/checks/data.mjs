// node scripts/checks/data.mjs <基线 dist 绝对路径>
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { packTrail, restoreTrails } from '../../vite.config.js';
const baseline=process.argv[2];
const sha = data => createHash('sha256').update(data).digest('hex');
const read = file => fs.readFileSync(file);
const source = read('public/data/spacecraft.json');
assert.deepEqual(read('dist/data/spacecraft.json'),source);
const original = JSON.parse(source);
const roster = JSON.parse(read('data/missions.json'));
assert.deepEqual(original.missions.map(({position,...m})=>m),roster.missions);
assert.ok(roster.excluded.some(e=>e.name==='嫦娥五号轨道器'));
assert.ok(!JSON.stringify(roster.excluded).includes('嫦娥六号'));
assert.equal(new Set(original.missions.map(m=>m.id)).size,51);
if(baseline) {
  // v1.4 原始数据。只允许构建时间变化及末尾追加一项，连同所有轨迹逐字段比对。
  const prev=JSON.parse(read(path.join(baseline,'data/spacecraft.json')));
  assert.equal(prev.missions.length,50);
  assert.equal(prev.missions.reduce((n,m)=>n+m.timeline.length,0),219);
  assert.equal(original.missions.at(-1).id,'change-6');
  assert.deepEqual({...original,generatedAt:prev.generatedAt,missions:original.missions.slice(0,-1)},prev);
  console.log('原有 50 项、轨迹、29 张资料卡、星历时间与 v1.4 逐字段一致');
}
const html=read('dist/index.html').toString();
assert.ok(html.includes('data-counts="51,29"'));
function expand(attr) {
  const url=html.match(new RegExp('data-'+attr+'="(.*?)"'))[1];
  const bytes=read(path.join('dist',url));
  assert.ok(url.includes(sha(bytes).slice(0,16)));
  console.log(attr,url,bytes.length);
  return JSON.parse(gunzipSync(bytes));
}
const map=restoreTrails(expand('pack')), details=expand('details');
const sample = Array.from({length:6},(_,i)=>[i,1e-8,-i]);
assert.equal(packTrail('trail',sample),sample);
assert.equal(packTrail('geoTrail',sample),sample);
assert.throws(()=>restoreTrails({small:{a:{trail:{d5:[1,2]}}},missions:[]}),/轨迹格式/);
assert.equal(map.generatedAt,details.generatedAt);
assert.ok(map.missions.every(m=>!m.timeline && !m.sources && !m.description_zh));
for(const [a,b] of [[map.missions,details.missions],[map.bodyInfo.bodies,details.bodyInfo.bodies]]) {
  assert.deepEqual(a.map(x=>x.id),b.map(x=>x.id));
  a.forEach((v,i)=>Object.assign(v,b[i]));
}
assert.deepEqual(map,original);
const counts=[map.asOf,map.missions.length,map.missions.filter(m=>m.position.method==='horizons').length,
  map.bodyInfo.bodies.length,map.missions.reduce((n,m)=>n+m.timeline.length,0)];
assert.deepEqual(counts,['2026-12-26',51,39,29,224]);
assert.equal(map.missions.filter(m=>m.position.method==='estimated').length,12);
const ce=map.missions.find(m=>m.id==='change-6'), sr=map.missions.find(m=>m.id==='spektr-rg');
assert.deepEqual([ce.name_zh,ce.agency,ce.group,ce.system,ce.target_body,ce.status,ce.estimate.body],
  ['嫦娥六号轨道器',['CNSA'],'日地L2','earth','sel2','uncertain','L2']);
assert.deepEqual(ce.timeline.map(e=>e.date),['2024-05-03','2024-05-08','2024-06-06','2024-06-25','2026-04-21']);
assert.match(ce.timeline[3].zh,/轨道器与返回器分离.*轨道器完成规避机动.*返回器.*着陆/);
assert.match(ce.instruments.join(' '),/巴基斯坦立方星.*已与轨道器分离/);
assert.equal(ce.launch_mass_kg,null);
assert.equal(ce.horizons_id,null);
assert.equal(ce.position.method,'estimated');
assert.match(ce.status_note_zh,/2026 年 4 月 21 日.*当时状态正常/);
assert.match(ce.position.note_zh,/150 万公里.*示意.*现址未知/);
assert.ok(ce.sources.some(s=>s.url.endsWith('t20260422_196479.html')));
assert.ok(ce.sources.some(s=>s.url.endsWith('/task/change6.html')));
assert.ok(!('offset_km' in ce.estimate));
for(const key of ['geo','helio','dist_earth_km','dist_sun_km','light_time_s'])
  assert.deepEqual(ce.position[key],sr.position[key]);
for(const key of ['trail','geoTrail','moonRel','altitude_km','epoch']) assert.ok(!(key in ce.position));
const l2=map.missions.filter(m=>m.target_body==='sel2').sort((a,b)=>a.position.dist_earth_km-b.position.dist_earth_km);
assert.deepEqual(l2,map.missions.filter(m=>m.group==='日地L2').sort((a,b)=>a.position.dist_earth_km-b.position.dist_earth_km));
assert.deepEqual(l2.map(m=>m.id),['roman','spektr-rg','change-6','jwst','euclid']);
console.log('日地 L2 资料卡与分组',l2.map(m=>m.id),'共用参考点，无新增轨迹');
console.log('日期、任务、星历、资料卡、事件',counts,'原始数据 SHA-256',sha(source));
const assets=JSON.parse(read('public/data/images.json'));
assert.deepEqual(read('dist/data/images.json'),read('public/data/images.json'));
const cn=map.missions.filter(m=>m.agency.some(a=>a==='CAS'||a==='CNSA'));
// 离线比对逐项核实过的图源。第二列仅为已确认的 CC BY 版本。
const pair='https://www.cnsa.gov.cn/n6758823/n6758844/n10518102/n10518147/c10503942/content.html';
const photos={
  'change-6':['https://proximareport.com/articles/change-6-moon-bound/'],
  'change-4':['https://commons.wikimedia.org/wiki/File:ChangE-4_-_PCAM.png','2.0'],
  'queqiao-1':['https://commons.wikimedia.org/wiki/File:Separation_of_Queqiao.jpg','4.0'],
  'queqiao-2':['https://proximareport.com/articles/china-queqiao-2/'],
  'tiandu-1':[pair],
  'tiandu-2':[pair],
  'dro-a':['https://aircas.cas.cn/dqyd/gzdt/202506/t20250606_7799041.html'],
  'dro-b':['https://xinwen.bjd.com.cn/content/s68032171e4b08edd28f7cb30.html'],
  'tianwen-1':['https://commons.wikimedia.org/wiki/File:Tianwen-1_in_Mars_orbit.jpg','4.0'],
  'tianwen-2':['https://www.cnsa.gov.cn/n6759533/c10706693/content.html'],
};
assert.equal(cn.length,10);
assert.equal(cn.filter(m=>m.agency.includes('CNSA')).length,8);
assert.equal(cn.filter(m=>m.agency.includes('CAS')).length,2);
assert.equal(sha(read(assets['change-6'].original)),'268ca792c6f0611ad1fa5a2e51156c2e42548f270a5accec14e0dd3c72eb2e97');
assert.deepEqual(assets['change-6'].crop,{thumb:[314,274,432,432]});
assert.match(assets['change-6'].credit,/中国空间技术研究院/);
assert.match(assets['change-6'].caption,/总装全景.*轨道器.*下部/);
assert.deepEqual(cn.map(m=>m.id).sort(),Object.keys(photos).sort());
for(const m of cn) {
  const img=assets[m.id];
  const [sourceUrl,version]=photos[m.id];
  assert.ok(img,m.id+' 缺少实拍记录');
  assert.equal(img.model,false,m.id+' 必须使用实拍');
  for(const key of ['subject','caption','credit','original'])assert.match(img[key],/\S/,m.id+' 缺少 '+key);
  assert.equal(img.source,sourceUrl,m.id+' 图源与已核实的 HTTPS 地址不符');
  assert.doesNotMatch([img.subject,img.caption,img.original,decodeURIComponent(img.source)].join(' '),
    /转运|展品|模型|效果图|示意图|mockup/i,m.id+' 题材不符');
  if(version) {
    assert.equal(img.license,'CC BY '+version,m.id+' 许可不符');
    assert.equal(img.licenseUrl,'https://creativecommons.org/licenses/by/'+version+'/',m.id+' 许可链接不符');
  } else {
    assert.equal(img.license,'未核实开放许可',m.id+' 需如实标注许可状态');
    assert.equal(img.licenseUrl,undefined,m.id+' 不应附未经核实的许可链接');
  }
  assert.ok(read(img.original).length>0,m.id+' 原图为空');
  assert.equal(img.thumb,'img/thumb/'+m.id+'.webp');
  assert.equal(img.md,'img/md/'+m.id+'.webp');
  console.log(m.id,img.subject,sha(read(img.original)),...[img.thumb,img.md].map(url=>{
    const buf=read('dist/'+url);
    assert.equal(buf.toString('ascii',0,4),'RIFF');
    assert.equal(buf.toString('ascii',8,12),'WEBP');
    assert.deepEqual(buf,read('public/'+url));
    if(baseline && m.id==='change-4')assert.deepEqual(buf,read(path.join(baseline,url)));
    return buf.length;
  }));
}
let n=0;
for (const file of fs.readdirSync('dist/textures',{recursive:true}).filter(f=>f.endsWith('.webp'))) {
  const name='textures/'+file;
  if(baseline)assert.deepEqual(read('dist/'+name),read(path.join(baseline,name)));
  n++;
}
assert.equal(n,24);
console.log('通过，星历重组全字段一致，贴图',n,'基线校验',!!baseline);
