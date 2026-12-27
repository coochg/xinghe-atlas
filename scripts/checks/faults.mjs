import { launch, open, save, out, snapshot } from './browser.mjs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const browser = await launch();
const results = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const preview = 'http://127.0.0.1:4174/';
const base = 'http://127.0.0.1:14174/';
const pack = /\/spacecraft-[\da-f]+\.gz$/, details = /\/details-[\da-f]+\.gz$/, raw = /\/spacecraft\.json$/;
const scenarios = ['原版慢载','原版星历失败','原版脚本失败','原版绘图失败','预览慢载','星历断流','星历503','错误内容','损坏压缩包','损坏轨迹','已解压','旧浏览器','星历全失败','断网恢复','脚本失败','样式失败','绘图失败','正文迟到','正文失败','贴图失败','星历超时','脚本挂起'];
const chosen = process.argv.slice(2);
try {
  for (const name of scenarios.filter(name => !chosen.length || chosen.includes(name))) {
    const { context, page, requests, errors } = await open(browser);
    const original = name.startsWith('原版');
    const url = original ? base : preview;
    const record = { name, url, errors, requests };
    const before = async () => {
      record.before = await snapshot(page);
      await page.screenshot({ path: out + '/故障-' + name + '.png' });
    };
    const ready = () => page.waitForSelector('#loader.gone',{state:'attached', timeout:35000});
    const failed = async (text, timeout=9000) => {
      await page.waitForFunction(q => document.querySelector('#loadStatus').textContent.includes(q) &&
        !document.querySelector('#retry').hidden && !document.querySelector('#loader').classList.contains('gone'),text,{timeout});
      await before();
    };
    const count = re => requests.filter(r=>re.test(r.url)).length;
    const reject = r => r.fulfill({status:503,body:'不可用'});
    const hang = r => new Promise(resolve => page.once('close', resolve));
    const go = (hash='') => page.goto(url+hash, {waitUntil:'commit'});
    const once = (regex, fn) => page.route(regex, fn, { times:1 });
    let restored = false;
    try {
      if(name.includes('慢载')) {
        await once(pack, async r => { await delay(9800); await r.continue(); });
        await go();
        await failed('加载较慢',11000);
        await ready();
        assert.equal(count(raw),0);
      } else if(name.includes('绘图失败')) {
        await page.addInitScript(()=>{
          const get=HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext=function(t,...args) {
            return t.includes('webgl') ? null : get.call(this,t,...args);
          };
        });
        await go();
        await failed('绘制失败');
        assert.equal(count(raw),0);
      } else if(name.includes('脚本失败') || name==='样式失败' || name==='脚本挂起') {
        await once(name==='样式失败'?/\.css$/:/\.js$/,name==='脚本挂起'?hang:reject);
        await go();
        await failed(original?'加载较慢':name==='脚本挂起'?'响应超时':name.replace('失败','加载失败'),60000);
        if (!original) { await page.click('#retry'); await ready(); restored=true; }
      } else if(name==='原版星历失败'||name==='星历全失败'){
        await once(pack,reject); await once(raw,r=>r.abort('failed'));
        await go();
        await failed('星历加载失败');
        assert.equal(count(raw),1);
        await page.click('#retry'); await ready(); restored=true;
      } else if(name==='断网恢复'){
        await once(pack,async r=>{
          await page.waitForFunction(()=>document.querySelector('#texProgress .txt')?.textContent.includes('0/12'));
          await context.setOffline(true);
          await r.abort('internetdisconnected');
        });
        await go(); await failed('网络已断开');
        assert.equal(count(raw),0);
        await context.setOffline(false); await ready(); restored=true;
      } else if(name==='正文迟到'||name==='正文失败'){
        if(name==='正文迟到')await once(details,async r=>{await delay(2400); await r.continue()});
        else { await once(details,reject); await once(raw,reject); }
        await go('#probe=voyager-1'); await ready();
        await page.waitForSelector(name==='正文迟到'?'.pending':'#retryDetails');
        await before();
        if(name==='正文失败')await page.click('#retryDetails');
        await page.waitForSelector('#detailBody .timeline');
        assert.equal(await page.locator('#detail h2').textContent(),'旅行者 1 号');
        assert.equal(count(pack),1); restored=true;
      } else if(name==='贴图失败'){
        await once(/\/sun\.webp/,reject); await go(); await ready();
        await page.waitForSelector('#retryTextures'); await before();
        await page.click('#retryTextures'); await page.waitForSelector('#texProgress.done',{state:'attached'});
        assert.equal(count(/\/textures\//),13); assert.equal(count(/\/sun\.webp/),2);
        restored=true;
      } else {
        if(name==='旧浏览器')await page.addInitScript(()=>{delete window.DecompressionStream;delete window.ResizeObserver;delete window.IntersectionObserver});
        if(name==='已解压')await once(pack, async r=>r.fulfill({body:gunzipSync(await (await r.fetch()).body()),contentType:'application/json'}));
        if(name==='损坏压缩包')await once(pack,r=>r.fulfill({body:Buffer.from([31,139,8,0])}));
        if(name==='损坏轨迹')await once(pack,async r=>{
          const data=JSON.parse(gunzipSync(await (await r.fetch()).body()));
          data.missions[0].position.trail={d5:[1,2]};
          await r.fulfill({json:data});
        });
        if(name==='错误内容')await once(pack,r=>r.fulfill({json:{missions:[{}],bodies:{earth:{}}}}));
        if(name==='星历503')await once(pack,reject);
        if(name==='星历断流')await once(pack,r=>r.abort('connectionreset'));
        if(name==='星历超时')await once(pack,hang);
        await go(); await ready();
        assert.equal(count(raw),Number(name!=='已解压'));
        assert.equal(count(pack),Number(name!=='旧浏览器'));
        assert.equal(count(details),Number(name==='已解压'));
        restored=true;
      }
      if(restored || name.includes('慢载')) {
        await page.waitForFunction(()=>window.atlas?.data.missions[0].timeline?.length && document.querySelector('#texProgress').classList.contains('done'));
        assert.equal(await page.evaluate(()=>window.atlas.data.missions.length),original ? 50 : 51);
      }
      record.ok=true;
    } catch(e) {
      record.error=String(e); process.exitCode=1;
      await page.screenshot({path:out+'/调试-'+name+'.png'}).catch(()=>{});
    } finally {
      record.after=await snapshot(page).catch(()=>null);
      console.log(name,record.ok||record.error,record.after?.log?.at(-1));
      results.push(record);
      save(chosen.length?'faults-part':'faults',results);
      await context.close();
    }
  }
} finally { await browser.close(); }
