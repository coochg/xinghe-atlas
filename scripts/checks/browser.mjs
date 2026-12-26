// 测试库可单独装在临时目录，避免修改项目依赖。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright-core');
export const out = process.env.RESULTS;
if (!out || !path.isAbsolute(out)) throw Error('请指定 RESULTS 绝对路径');
fs.mkdirSync(out, {recursive:true});
export const save = (name, data) => fs.writeFileSync(path.join(out, name+'.json'), JSON.stringify(data, null, 2));
export const launch = () => chromium.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true, args:[...(process.env.DIRECT ? ['--no-proxy-server'] : []),'--enable-unsafe-swiftshader','--disable-background-networking','--no-first-run']
});
export async function open(browser, width=360, height=632) {
  const context = await browser.newContext({viewport:{width,height}, locale:'zh-CN',
    isMobile:width<=820, hasTouch:width<=820, deviceScaleFactor:1, serviceWorkers:'block'});
  const page = await context.newPage();
  const errors=[], requests=[];
  page.on('pageerror', e=>errors.push(String(e)));
  page.on('console', msg=>{if(['error','warning'].includes(msg.type())) errors.push(msg.text())});
  page.on('response', r=>requests.push({url:r.url(),status:r.status(),encoding:r.headers()['content-encoding'],cache:r.headers()['cache-control']}));
  page.on('requestfailed', r=>requests.push({url:r.url(),failure:r.failure()?.errorText}));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await page.addInitScript(()=>{
    const log=window.loadLog=[];
    const read=()=>{
      const status=document.querySelector('#loadStatus')?.textContent;
      const retry=document.querySelector('#retry');
      const gone=document.querySelector('#loader')?.classList.contains('gone');
      const textures=document.querySelector('#texProgress .txt')?.textContent;
      const done=document.querySelector('#texProgress')?.classList.contains('done');
      const line=[status, retry && !retry.hidden, gone, textures, done].join('|');
      if(status && log.at(-1)?.line!==line) log.push({ms:Math.round(performance.now()),line});
      if(gone && !window.canUse) {
        const btn=document.querySelector(innerWidth<=820?'#mobileListBtn':'#search');
        const {x,y,width,height}=btn.getBoundingClientRect();
        if(window.atlas && btn.contains(document.elementFromPoint(x+width/2,y+height/2)) && !btn.closest('[inert]'))
          window.canUse=Math.round(performance.now());
      }
    };
    new MutationObserver(read).observe(document,{childList:true,attributes:true,subtree:true,attributeFilter:['class','hidden']});
    document.addEventListener('transitionend',e=>{
      if(e.target.id==='loader' && e.propertyName==='opacity') window.fadeEnd=Math.round(performance.now());
    });
  });
  return {context,page,cdp,errors,requests};
}
export async function snapshot(p) {
  return p.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    const timings=performance.getEntriesByType('resource').map(({name,startTime,responseStart,responseEnd,transferSize,encodedBodySize,nextHopProtocol,responseStatus})=>({
      url:name, start:Math.round(startTime), first:Math.round(responseStart), end:Math.round(responseEnd),transferSize,encodedBodySize,nextHopProtocol,responseStatus
    }));
    return {status:nav.responseStatus,ttfb:Math.round(nav.responseStart),html:Math.round(nav.responseEnd),
      dom:Math.round(nav.domContentLoadedEventEnd),load:Math.round(nav.loadEventEnd),
      paint:performance.getEntriesByType('paint').map(x=>[x.name, Math.round(x.startTime)]),
      marks:performance.getEntriesByType('mark').map(x=>[x.name, Math.round(x.startTime)]),
      ready:window.canUse,fade:window.fadeEnd,tex:window.loadLog?.find(x=>x.line.includes('12/12'))?.ms,
      asOf:window.atlas?.data.asOf, log:window.loadLog, timings};
  });
}

// 从真实字形位置读行，防止窄屏将“玉兔二号”拆开。
export async function missionLines(locator) {
  return locator.evaluate(el=>{
    const range=document.createRange(), lines=new Map();
    for(let i=0;i<el.textContent.length;i++){
      range.setStart(el.firstChild,i);
      range.setEnd(el.firstChild,i+1);
      const top=Math.round(range.getBoundingClientRect().top);
      lines.set(top,(lines.get(top)||'')+el.textContent[i]);
    }
    return [...lines.values()].map(s=>s.trim()).filter(Boolean);
  });
}
