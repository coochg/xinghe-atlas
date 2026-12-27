// 独立无头浏览器。PREVIEW 指向本机预览，也可用 DIST 直接读取隔离构建。
import assert from 'node:assert/strict';
import path from 'node:path';
import { launch, open, out, save } from './browser.mjs';

const dist = process.env.DIST && path.resolve(process.env.DIST);
const url = dist ? 'http://127.0.0.1/' : process.env.PREVIEW;
assert.ok(dist || (new URL(url).port && new URL(url).port !== '4173'), '请指定预览端口');
const browser = await launch();
const results = [];
try {
  for (const [width, height, size] of [[360,624,130], [412,760,100]]) {
    const { page, cdp, context, errors, requests } = await open(browser, width, height);
    const name = `${width}x${height}-${size}`;
    const shot = part => page.screenshot({ path: path.join(out, name + '-' + part + '.png') });
    page.setDefaultTimeout(9000);
    if (dist) await page.route('**/*', route => {
      const resource = new URL(route.request().url());
      const file = path.join(dist, decodeURIComponent(resource.pathname === '/' ? 'index.html' : resource.pathname));
      if (resource.origin !== new URL(url).origin || !file.startsWith(dist + path.sep)) return route.abort();
      return route.fulfill({ path: file });
    });
    const swipe = async (x, y, dx, dy) => {
      const touch = (type, k) => cdp.send('Input.dispatchTouchEvent', { type,
        touchPoints: k == null ? [] : [{ x: x + dx*k, y: y + dy*k }] });
      await touch('touchStart', 0);
      for (let i=1; i<=8; i++) {
        await touch('touchMove', i/8);
        await page.waitForTimeout(22);
      }
      await touch('touchEnd');
    };
    async function checkMap(id) {
      await page.waitForFunction(id => {
        const s = window.atlas.scene;
        const card = document.querySelector('#detail.open.peek');
        if (!card || s.tween || s.selected !== id || !s.selRing.visible || !s.labelRects.has(id)) return false;
        const p = s.selRing.position.clone().project(s.camera);
        const mid = (card.getBoundingClientRect().top + document.querySelector('.topbar').getBoundingClientRect().bottom)/2;
        return Math.abs(p.x*innerWidth/2)<2 && Math.abs((1-p.y)*innerHeight/2-mid)<2;
      }, id);
      const info = await page.evaluate(id => {
        const s = window.atlas.scene, q = sel => document.querySelector(sel);
        const card = q('#detail').getBoundingClientRect(), box = s.labelRects.get(id);
        const p = s.selRing.position.clone().project(s.camera);
        const x = (1+p.x)*innerWidth/2, y = (1-p.y)*innerHeight/2;
        return { x,y,box, hit:s.pick([x,y],28), top:card.top, fraction:card.height/innerHeight,
          fit:q('#probeSummary').scrollWidth<=q('#probeSummary').clientWidth+1 &&
            q('.summary-data').getBoundingClientRect().bottom<=card.bottom &&
            q('.summary-phase').clientHeight>0,
          controls:!q('#stage').inert && !q('.mbar').inert && q('.mbar').getBoundingClientRect().top>=card.bottom &&
            [...document.querySelectorAll('.mbar button,#toggleDetail,#closeDetail')].every(b=>{
              const r=b.getBoundingClientRect();
              return b.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
            }) };
      }, id);
      assert.ok(info.fit && info.controls && info.hit===id && info.box.bottom<info.top &&
        info.fraction>=.4 && info.fraction<=.45, JSON.stringify(info));
      return info;
    }
    try {
      await page.goto(url);
      await page.waitForFunction(()=>window.canUse && document.querySelector('#texProgress.done'));
      if (size===130) await page.evaluate(()=>document.documentElement.style.fontSize='113.75%');
      await page.tap('#mobileListBtn');
      await page.fill('#search','中国');
      const row = page.locator('[data-id=tianwen-1]');
      await row.scrollIntoViewIfNeeded();
      // tap may scroll the row again while the bottom sheet is sliding in.
      await row.evaluate(el=>el.addEventListener('click',()=>{
        window.scrollAtTap=document.querySelector('#probeList').scrollTop;
      },{once:true,capture:true}));
      await row.tap();
      const scroll = await page.evaluate(()=>window.scrollAtTap);
      assert.ok(scroll>0);
      const portrait = await checkMap('tianwen-1');
      assert.ok(!requests.some(r=>r.url.includes('/md/')), '摘要只加载缩略图');
      assert.ok(requests.some(r=>r.url.includes('/thumb/tianwen-1.webp')&&r.status===200));
      assert.match(await page.innerText('#probeSummary'),/估算位置/);
      await shot('定位');
      const before = await page.evaluate(()=>atlas.scene.camera.position.toArray());
      await swipe(48,portrait.y,88,8);
      assert.notDeepEqual(await page.evaluate(()=>atlas.scene.camera.position.toArray()), before);
      await swipe(width/2,portrait.top+120,0,-104);
      await page.waitForSelector('#detail.open:not(.peek) .hero img.ready');
      const hero = await page.locator('.hero').boundingBox();
      await swipe(width/2,hero.y+hero.height-20,0,-135);
      await page.waitForFunction(()=>document.querySelector('#detailBody').scrollTop>40);
      const photoScroll = await page.locator('#detailBody').evaluate(el=>el.scrollTop);
      await shot('照片上滑');
      await page.locator('.tlinks [data-body=mars]').scrollIntoViewIfNeeded();
      const reading = await page.locator('#detailBody').evaluate(el=>el.scrollTop);
      await page.tap('.tlinks [data-body=mars]');
      await page.waitForSelector('.body-hero');
      assert.ok(!await page.isVisible('#toggleDetail'));
      await page.tap('.plist [data-probe=curiosity]');
      await page.waitForSelector('[data-photo=curiosity]');
      await page.goBack();
      await page.waitForSelector('.body-hero');
      await page.tap('#backDetail');
      await page.waitForSelector('[data-photo=tianwen-1]');
      assert.equal(await page.locator('#detailBody').evaluate(el=>el.scrollTop), reading);
      await page.tap('#backDetail');
      await page.waitForSelector('#listPanel.open');
      assert.equal(await page.inputValue('#search'),'中国');
      assert.equal(await page.locator('#probeList').evaluate(el=>el.scrollTop), scroll);
      await row.tap();
      await checkMap('tianwen-1');
      await page.setViewportSize({width:height, height:width});
      const landscape = await checkMap('tianwen-1');
      await shot('横屏');
      await page.setViewportSize({width,height});
      await checkMap('tianwen-1');
      await page.tap('#toggleDetail');
      await page.waitForSelector('.hero img.ready');
      await swipe(width/2,100,0,120);
      await checkMap('tianwen-1');
      await swipe(width/2,portrait.top+65,0,108);
      await page.waitForSelector('#reopenProbe');
      await page.waitForFunction(()=>location.hash.startsWith('#view=') && Math.abs(atlas.scene.shiftY)<1);
      assert.ok(await page.evaluate(()=>atlas.scene.selected==='tianwen-1' && atlas.scene.selRing.visible));
      await page.touchscreen.tap(width/2,height/2);
      await checkMap('tianwen-1');
      await page.tap('#closeDetail');
      await page.waitForFunction(()=>!atlas.scene.selected && !document.querySelector('.panel.open') && location.hash.startsWith('#view='));
      await page.goto('about:blank');
      await page.goto(url+'#probe=change-6');
      await page.waitForSelector('#detail.open:not(.peek) [data-photo=change-6]');
      await page.tap('#toggleDetail');
      await checkMap('change-6');
      const summary = await page.innerText('#probeSummary');
      assert.match(summary,/参考点/);
      assert.doesNotMatch(summary,/光行时/);
      await shot('参考点');
      assert.deepEqual(errors, []);
      assert.deepEqual(requests.filter(r=>r.status>=400 || r.failure), []);
      results.push({name,portrait,landscape,photoScroll,reading,scroll,summary});
      save('gestures',results);
      console.log(name,'定位、拖动、照片滚动、跨卡与列表返回、横屏、收起、隐藏、标记重开和深链接通过');
    } catch (error) {
      await shot('手势调试').catch(()=>{});
      throw error;
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
