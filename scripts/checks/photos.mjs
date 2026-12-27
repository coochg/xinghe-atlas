// 逐项核对图源、浏览器实际请求的版本、题注及取景。外链仅核对地址。
import { launch, open, out, save, missionLines } from './browser.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const url = process.env.PREVIEW || 'http://127.0.0.1:4174/';
assert.equal(new URL(url).port,'4174');
const info = JSON.parse(fs.readFileSync('public/data/images.json'));
const commons='https://commons.wikimedia.org/wiki/File:';
const pair='https://www.cnsa.gov.cn/n6758823/n6758844/n10518102/n10518147/c10503942/content.html';
const expected = {
  'change-6':['https://proximareport.com/articles/change-6-moon-bound/',/总装全景.*轨道器.*下部/],
  'tiandu-2':[pair,/组合体/],
  'queqiao-2':['https://proximareport.com/articles/china-queqiao-2/',/吊装/],
  'tiandu-1':[pair,/组合体/],
  'change-4':[commons+'ChangE-4_-_PCAM.png',/嫦娥四号着陆器/,'2.0'],
  'dro-a':['https://aircas.cas.cn/dqyd/gzdt/202506/t20250606_7799041.html',/DRO-B 拍下了 DRO-A/],
  'dro-b':['https://xinwen.bjd.com.cn/content/s68032171e4b08edd28f7cb30.html',/DRO-A 拍下的 DRO-B/],
  'queqiao-1':[commons+'Separation_of_Queqiao.jpg',/分离/,'4.0'],
  'tianwen-1':[commons+'Tianwen-1_in_Mars_orbit.jpg',/分离式相机/,'4.0'],
  'tianwen-2':['https://www.cnsa.gov.cn/n6759533/c10706693/content.html',/局部.*返回舱/],
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const version = file=>new URL(file+'?v='+hash(fs.readFileSync('public/'+file)).slice(0,16),url).href;
const browser = await launch(), all=[];
const preset=process.argv.slice(2);
try {
  for(const [w,h] of [[412,760],[360,624],[360,632],[1600,782]]) for(const font of [100,130]) {
    const key=w+'x'+h+'-'+font;
    if(preset.length && !preset.includes(key))continue;
    const {context,page,requests,errors}=await open(browser,w,h);
    page.setDefaultTimeout(8000);
    const resp=await page.goto(url);
    assert.equal(resp.status(),200);
    const sha=hash(await resp.body());
    assert.equal(sha,hash(fs.readFileSync('dist/index.html')));
    await page.waitForFunction(()=>window.atlas?.data.missions[0].timeline?.length && document.querySelector('#texProgress.done'));
    if(font===130)await page.evaluate(()=>document.documentElement.style.fontSize='113.75%');
    const mobile=w<=820;
    if(mobile) {
      assert.equal(requests.filter(r=>r.url.includes('/img/')).length,0);
      await page.tap('#mobileListBtn');
    }
    assert.equal(requests.filter(r=>r.url.includes('/md/')).length,0);
    const shot=type=>page.screenshot({path:out+'/照片-'+key+'-'+type+'.png',animations:'disabled'});
    await page.fill('#search','中国');
    await page.waitForSelector('.probe-row img.ok');
    assert.equal(await page.locator('.probe-row .thumb img').count(),10);
    assert.equal(await page.locator('.probe-row .thumb small').count(),0);
    assert.deepEqual(await page.locator('.probe-row').evaluateAll(rows=>rows.map(r=>r.dataset.id)),Object.keys(expected));
    await page.waitForTimeout(480);
    await shot('列表');
    for(const [id,[src,subject,lic]] of Object.entries(expected)) {
      const data=info[id];
      assert.equal(data.source,src);
      assert.match(data.caption,subject);
      assert.equal(data.licenseUrl,lic?'https://creativecommons.org/licenses/by/'+lic+'/':undefined);
      assert.equal(data.model,false);
      const row=page.locator('.probe-row[data-id="'+id+'"]');
      await row.scrollIntoViewIfNeeded();
      const thumb=row.locator('.thumb img.ok');
      await thumb.waitFor();
      assert.equal(await thumb.evaluate(img=>img.currentSrc),version(data.thumb));
      assert.equal(await thumb.evaluate(img=>img.naturalWidth),160);
      assert.equal(await row.locator('.thumb').innerText(),'');
      assert.ok(!requests.some(r=>r.url===version(data.md)));
      if(mobile){
        await row.tap();
        await page.waitForSelector('#detail.peek #probeSummary');
        await page.tap('#toggleDetail');
      }else await row.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#detail.open .hero img')?.naturalWidth>0);
      await page.waitForTimeout(435);
      assert.ok(page.url().endsWith('#probe='+id));
      assert.equal(await row.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.d-sec h3 small').last().textContent(),'日期为北京时间');
      assert.equal(await page.locator('.launch .u').textContent(),'北京时间');
      assert.equal(await page.locator('.launch .v').textContent(),await page.locator('.timeline time').first().textContent());
      const dims=await page.evaluate(()=>{
        const q=s=>document.querySelector('#detailBody '+s);
        const rect=s=>q(s).getBoundingClientRect();
        return {top:rect('.hero').top, imageBottom:rect('.hero img').bottom, title:rect('h2').top,
          fit:getComputedStyle(q('.hero img')).objectFit, width:q('.hero img').naturalWidth, height:q('.hero img').naturalHeight,
          caption:q('.caption').textContent, author:q('.photo-credit a').textContent,
          source:q('.photo-credit a').href,license:q('.photo-credit a:nth-child(2)')?.href,
          photo:q('.hero img').currentSrc,model:q('.hero img').classList.contains('model'),
          overflow:document.querySelector('#detailBody').scrollWidth-document.querySelector('#detailBody').clientWidth};
      });
      assert.ok(!dims.model && dims.overflow===0 && dims.width<=900 && dims.height>0,JSON.stringify(dims));
      assert.equal(dims.author,data.credit);
      assert.equal(dims.source,data.source);
      assert.equal(dims.license,data.licenseUrl);
      assert.equal(dims.caption,data.caption);
      assert.equal(dims.photo,version(data.md));
      assert.ok(dims.title>=dims.imageBottom,JSON.stringify(dims));
      if(id!=='tianwen-1')assert.equal(dims.fit,'contain');
      if(id==='change-4') {
        dims.lines=await missionLines(page.locator('#detailBody h2'));
        assert.ok(dims.lines.some(s=>s.includes('玉兔二号')),JSON.stringify(dims.lines));
      }
      await shot(id);
      all.push({key,id,sha,thumb:version(data.thumb),...dims});
      await page.goBack();
      await page.waitForSelector('#detail.open',{state:'hidden'});
      if(mobile)await page.waitForSelector('#listPanel.open');
      assert.equal(await page.inputValue('#search'),'中国');
    }
    assert.deepEqual(errors,[]);
    assert.ok(requests.every(r=>r.url.startsWith(url)&&r.status<400&&!r.failure));
    assert.equal(new Set(requests.filter(r=>r.url.includes('/md/')).map(r=>r.url)).size,10);
    console.log(key,'10 项通过',sha);
    save(preset.length?'photos-part':'photos',all);
    await context.close();
  }
  assert.ok(all.length,'未匹配任何测试尺寸');
} finally {await browser.close()}
