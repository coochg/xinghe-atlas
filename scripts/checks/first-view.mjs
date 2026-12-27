// 本机预览，慢图和失败均由独立浏览器上下文模拟。
import assert from 'node:assert/strict';
import { launch, open, out } from './browser.mjs';

const url = process.env.PREVIEW || 'http://127.0.0.1:4174/';
assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
const browser = await launch();
try {
  for (const view of ['solar','earth']) {
    const {page,context,cdp,requests,errors} = await open(browser);
    page.setDefaultTimeout(7500);
    const order = [];
    cdp.on('Network.requestWillBeSent', ({request})=>{
      const name = request.url.match(/\/textures\/sm\/(.+?)\.webp/);
      if(name)order.push([name[1],request.initialPriority]);
    });
    await page.goto(url+'#view='+view);
    await page.waitForFunction(()=>window.canUse && document.querySelector('#texProgress.done'));
    assert.equal(order.length,12);
    assert.equal(new Set(order.map(([name])=>name)).size,12);
    const fast=order.filter(([,priority])=>priority==='High').map(([name])=>name);
    assert.ok(fast.includes(view==='solar'?'sun':'earth_daymap'));
    assert.ok(fast.includes('stars_milky_way'));
    assert.ok(!requests.some(r=>r.url.includes('/img/')));
    await page.tap('#mobileBodiesBtn');
    await page.waitForSelector('.body-row');
    await page.waitForTimeout(400);
    assert.ok(!requests.some(r=>r.url.includes('/textures/')&&!r.url.includes('/sm/')));
    assert.ok(!requests.some(r=>r.failure||r.status>=400));
    assert.deepEqual(errors,[]);
    console.log(view,'高优先级贴图',fast,'天体列表复用手机贴图');
    await context.close();
  }
  const {page:p,requests} = await open(browser,360,624);
  p.setDefaultTimeout(7500);
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  await p.route('**/md/tianwen-2.webp*',async r=>{
    await gate;
    await r.fulfill({status:503,body:''});
  },{times:1});
  await p.goto(url+'#probe=tianwen-2',{waitUntil:'commit'});
  await p.waitForSelector('.hero .photo-preview');
  await p.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/thumb/tianwen-2.webp') && r.responseEnd));
  assert.equal(await p.locator('.hero img').evaluate(img=>img.naturalWidth),0);
  await p.screenshot({path:out+'/大图等待.png'});
  release();
  await p.waitForSelector('.image-retry');
  assert.ok(await p.locator('.photo-preview').isVisible());
  await p.tap('.image-retry');
  await p.waitForSelector('.hero img.ready');
  assert.equal(await p.locator('.photo-preview').count(),0);
  assert.ok(await p.locator('.hero img').evaluate(img=>img.naturalWidth>160));
  assert.deepEqual(requests.filter(r=>r.url.includes('/md/tianwen-2.webp')).map(r=>r.status),[503,200]);
  assert.match(await p.locator('.big-stats').innerText(),/约 2350 万公里/);
  assert.equal(await p.locator('.launch .v').textContent(),'2025-05-29');
  assert.equal(await p.locator('.launch .u').textContent(),'北京时间');
  await p.goto('about:blank');
  await p.goto(url+'#probe=bepicolombo');
  await p.waitForSelector('.big-stats');
  assert.match(await p.locator('.big-stats').innerText(),/12 分钟/);
  console.log('缩略图占位、503 后重试、天问二号日期与估算、光行时进位通过');
} finally { await browser.close(); }
