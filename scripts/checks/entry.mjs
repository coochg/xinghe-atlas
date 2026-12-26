// 只读验证预览入口。仅测试上下文产生触控输入。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { launch,open,out,save,snapshot } from './browser.mjs';
const url=process.env.PREVIEW;
assert.equal(new URL(url).port,'4174');
const browser=await launch();
const results=[];
const sha=buf=>createHash('sha256').update(buf).digest('hex');
try {
  for (const [w,h] of [[360,632],[1600,782]]) {
    const {page:p,context,cdp,errors,requests}=await open(browser,w,h);
    p.setDefaultTimeout(6000);
    const response=await p.goto(url);
    assert.equal(response.status(),200);
    const hash=sha(await response.body());
    assert.equal(hash,sha(fs.readFileSync('dist/index.html')));
    await p.waitForFunction(()=>window.atlas?.data.missions[0].timeline?.length && document.querySelector('#texProgress.done'));
    const resultsAtLoad=await snapshot(p);
    if(w===360){
      await p.tap('#mobileListBtn');
      await p.tap('#fAgency');
      const box=await p.locator('#filterOptions').boundingBox();
      const x=box.x+box.width/2;
      const touch=(type,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:y?[{x,y}]:[]});
      await touch('touchStart',box.y+box.height-24);
      for(let i=1;i<=8;i++){
        await touch('touchMove',box.y+box.height-24-(box.height-55)*i/8);
        await p.waitForTimeout(30);
      }
      await touch('touchEnd');
      await p.waitForFunction(()=>document.querySelector('#filterOptions').scrollTop>0);
      await p.waitForTimeout(350);
      await p.getByRole('option',{name:'CAS',exact:true}).tap();
      await p.waitForFunction(()=>!history.state?.filter && document.querySelectorAll('.probe-row').length===2);
      await p.tap('#fAgency');
      await p.waitForSelector('[role=option][aria-selected=true]');
      assert.equal(await p.locator('[role=option][aria-selected=true]').textContent(),'CAS');
      await p.screenshot({path:out+'/入口-机构触屏选中.png'});
      await p.goBack();
      await p.waitForSelector('#filterOptions',{state:'hidden'});
      await p.tap('#fAgency');
      await p.getByRole('option',{name:'全部机构'}).tap();
      await p.waitForFunction(()=>!history.state?.filter);
      await p.tap('#fStatus');
      await p.getByRole('option',{name:'估算位置'}).tap();
      await p.waitForFunction(()=>document.querySelectorAll('.probe-row').length===12 && !history.state?.filter);
      assert.equal(await p.locator('.probe-row[data-id=change-6] .b-est').count(),1);
      await p.tap('#fTarget');
      await p.setViewportSize({width:360,height:438});
      await p.waitForTimeout(220);
      const menu=await p.locator('#filterOptions').boundingBox();
      assert.ok(menu.y>=6 && menu.y+menu.height<=432);
      await p.screenshot({path:out+'/入口-缩短视口.png'});
      await p.keyboard.press('Escape');
    } else {
      await p.focus('#fAgency');
      await p.keyboard.press('Space');
      await p.keyboard.press('c');
      assert.equal(await p.locator('.cursor').textContent(),'CNSA');
      await p.keyboard.press('Enter');
      await p.waitForFunction(()=>!history.state?.filter && document.querySelectorAll('.probe-row').length===8);
      assert.equal(await p.locator('.probe-row[data-id=change-6]').count(),1);
      await p.click('#fAgency');
      await p.screenshot({path:out+'/入口-桌面已选.png'});
      await p.keyboard.press('Tab');
      await p.waitForFunction(()=>!history.state?.filter);
      assert.equal(await p.evaluate(()=>document.activeElement.id),'fStatus');
      await p.click('[data-id=tianwen-1]');
      await p.waitForSelector('.hero img');
      await p.waitForTimeout(550);
      assert.equal(await p.locator('.probe-row.sel').getAttribute('data-id'),'tianwen-1');
      await p.screenshot({path:out+'/入口-桌面详情.png'});
    }
    assert.deepEqual(errors,[]);
    assert.ok(requests.every(r=>r.url.startsWith(url) && r.status<400));
    results.push({url,w,h,hash,requests,errors,resultsAtLoad,ok:true});
    save('entry',results);
    console.log(w,h,hash,requests.length,'通过');
    await context.close();
  }
}finally{await browser.close()}
