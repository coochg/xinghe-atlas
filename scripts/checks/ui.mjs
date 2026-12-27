import { launch, open, save, out, missionLines } from './browser.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser = await launch();
const url=process.env.PREVIEW || 'http://127.0.0.1:4174/';
assert.equal(new URL(url).port,'4174');
const source=JSON.parse(fs.readFileSync('public/data/spacecraft.json'));
const records=[];
const shot=(page,name)=>page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
const getRows = p=>p.locator('#probeList > li').evaluateAll(rows=>rows.map(x=>x.dataset.id||x.firstChild.textContent.trim()));
const ready = p=>p.waitForFunction(()=>window.atlas?.data.missions[0].timeline?.length && document.querySelector('#texProgress.done'));
const closed = p=>p.waitForFunction(()=>!history.state?.filter && document.querySelector('.filter-layer').hidden);
const ids=p=>p.locator('.probe-row').evaluateAll(rows=>rows.map(x=>x.dataset.id));
const sizes = [[360,624],[360,632],[390,664],[412,760],[1600,782]];
const preset=process.argv.slice(2);
try {
  const groups=['太阳','水星','金星','日地L1','日地L2','月球','火星','木星系','小天体','外太阳系'];
  const expected=(match=()=>true)=>groups.flatMap(group=>{
    const items=source.missions.filter(m=>m.group===group && match(m))
      .sort((a,b)=>a.position.dist_earth_km-b.position.dist_earth_km);
    return items.length?[group,...items.map(m=>m.id)]:[];
  });
  const current=expected();
  assert.equal(source.missions.length,51);
  const old=current.filter(id=>id!=='change-6');
  if(process.env.SAVED_BASE)assert.deepEqual(old,JSON.parse(fs.readFileSync(process.env.SAVED_BASE)).old);
  save('order',{old,current,baseline:!!process.env.SAVED_BASE});
  const cn=m=>m.agency.some(a=>['CNSA','CAS'].includes(a));
  for(const [w,h] of sizes)for(const font of [100,130]){
    const name=w+'x'+h+'-'+font;
    if(preset.length && !preset.includes(name))continue;
    const mobile=w<=820;
    const {context,page:p,errors,requests,cdp}=await open(browser,w,h);
    p.setDefaultTimeout(6000);
    const act=async selector=>mobile?p.tap(selector):p.click(selector);
    const record={name,url,errors,menus:{},checks:[]};
    const pass=x=>record.checks.push(x);
    async function openMenu(id) {
      await act('#f'+id);
      await p.waitForSelector('#filterOptions');
      const menu=await p.evaluate(()=>{
        const panel=document.querySelector('#filterOptions');
        const {left,top,right,bottom}=panel.getBoundingClientRect();
        const focused=document.activeElement;
        return {left,top,right,bottom,scrollable:panel.scrollHeight>panel.clientHeight,focus:focused.id,
          active:focused.getAttribute('aria-activedescendant'),selected:panel.querySelector('[aria-selected=true]')?.textContent,
          minHeight:Math.min(...[...panel.children].map(x=>x.offsetHeight))};
      });
      assert.ok(menu.left>=6 && menu.top>=6 && menu.bottom<=h-6 && menu.right<=w-6 && menu.minHeight>=44,JSON.stringify(menu));
      assert.equal(menu.focus,'f'+id);
      assert.ok(menu.active && menu.selected);
      record.menus[id]??=menu;
    }
    const choose=async (key,value)=>{
      await openMenu(key);
      const loc=p.getByRole('option',{name:value,exact:true});
      if (mobile)await loc.tap();else await loc.click();
      await closed(p);
    };
    const count=async (n,total=51)=>{
      assert.equal(await p.locator('#count').textContent(),n===total?String(n):n+' / '+total);
      assert.equal(await p.locator(total===29?'#mobileBodiesBtn b':'#mobileListBtn b').textContent(),String(total));
    };
    const checkFilters=async()=>{
      const dimensions=await p.locator('.filters button').evaluateAll(items=>items.map(item=>{
        const s=item.querySelector('span'),b=s.getBoundingClientRect(),v=item.querySelector('svg').getBoundingClientRect();
        return [s.textContent,b.width,s.scrollWidth,b.height,v.left-b.right,item.scrollWidth-item.clientWidth];
      }));
      assert.ok(dimensions.every(([,width,scroll,height,gap,excess])=>scroll<=width+1 && height<30 && gap>=1 && excess<=1),JSON.stringify(dimensions));
      return dimensions;
    };
    try {
      await p.goto(url);
      await ready(p);
      if(font===130)await p.evaluate(()=>document.documentElement.style.fontSize='113.75%');
      await p.waitForTimeout(350);
      record.root=await p.evaluate(()=>getComputedStyle(document.documentElement).fontSize);
      assert.deepEqual(await p.evaluate(()=>window.atlas.data),source);
      record.firstPhotos= requests.filter(r=>r.url.includes('/img/')).map(r=>r.url);
      assert.ok(!record.firstPhotos.some(x=>x.includes('/md/')));
      if(mobile) {
        assert.equal(record.firstPhotos.length,0);
        const bar=await p.locator('.mbar button').evaluateAll(buttons=>buttons.map(b=>{
          const r=b.getBoundingClientRect();
          return [b.id,r.left,r.right,r.height,!!b.querySelector('svg')?.getBoundingClientRect().width];
        }));
        record.bar=bar;
        assert.equal(bar.length,5);
        assert.ok(bar.every(([,l,r,h],i)=>l>=0 && r<=w && h>=40 && (!i||bar[i-1][2]<=l+1)),JSON.stringify(bar));
        await shot(p,name+'-星图');
        await act('#mobileListBtn');
      }
      await p.waitForSelector('.probe-row img.ok');
      await p.waitForTimeout(520);
      const rows=await getRows(p);
      assert.deepEqual(rows,current);
      assert.equal(new Set(await ids(p)).size,51);
      const thumbs=await p.locator('.probe-row .thumb').evaluateAll(nodes=>nodes.filter(n=>{
        const img=n.querySelector('img');
        return n.textContent.trim() || n.querySelector('small') ||
          ['::before','::after'].some(ps=>getComputedStyle(n,ps).content!=='none') ||
          (img && (img.offsetHeight!==n.clientHeight || img.offsetWidth!==n.clientWidth || img.alt));
      }).map(n=>n.parentElement.dataset.id));
      assert.deepEqual(thumbs,[]);
      assert.equal(await p.locator('.probe-row .badges .badge:first-child').count(),51);
      assert.equal(await p.locator('.probe-row .meta').count(),51);
      await count(51);
      record.rows=rows;
      pass('全部51项分组和地距逐行比对，无重复、缩略图小字或遮罩');
      const bad=await p.locator('.probe-row').evaluateAll(rows=>rows.filter(r=>{
        const [im,txt,dist]=Array.from(r.children).map(c=>c.getBoundingClientRect());
        return im.right>txt.left || txt.right>dist.left || r.scrollWidth-r.clientWidth>1;
      }).map(r=>r.dataset.id));
      assert.deepEqual(bad,[]);
      await checkFilters();
      pass('行、缩略图无重叠，首屏无详情请求');
      await shot(p,name+'-探测器');
      await openMenu('Agency');
      await shot(p,name+'-机构');
      await p.keyboard.press('End');
      await p.waitForFunction(()=>document.querySelector('#filterOptions').scrollTop>0);
      assert.equal(await p.locator('.cursor').textContent(),'Roscosmos');
      await p.keyboard.press('Enter');
      await closed(p);
      await count(1);
      record.longLabel=await checkFilters();
      await shot(p,name+'-Roscosmos');
      await openMenu('Agency');
      assert.equal(await p.locator('[role=option][aria-selected=true]').textContent(),'Roscosmos');
      await p.keyboard.press('Home'); await p.keyboard.press('Enter'); await closed(p);
      await count(51);
      await openMenu('Target');
      if(font===100) await shot(p,name+'-目标');
      await p.keyboard.press('Escape'); await closed(p);
      assert.equal(await p.evaluate(()=>document.activeElement.id),'fTarget');
      await openMenu('Status');
      if(font===100)await shot(p,name+'-状态');
      if(mobile)await p.touchscreen.tap(w-6,20);else await p.mouse.click(w-6,20);
      await closed(p);
      await openMenu('Agency');
      await p.goBack(); await closed(p);
      assert.ok(await p.locator('#listPanel').isVisible());
      pass('三菜单位置、选中、滚动、外点、Esc、焦点、浏览器返回、长机构名');
      await choose('Agency','CNSA'); await count(8);
      assert.deepEqual(await getRows(p),expected(m=>m.agency.includes('CNSA')));
      await p.fill('#search','天问2号'); await count(1);
      assert.deepEqual(await ids(p),['tianwen-2']);
      await act('#clearFilters');
      assert.equal(await p.inputValue('#search'),'');
      assert.equal(await p.locator('#fAgency span').innerText(),'全部机构');
      assert.deepEqual(await getRows(p),current);
      await p.fill('#search','木卫四'); await count(2);
      assert.equal(await p.locator('.group-h.related span').innerText(),'2');
      assert.deepEqual((await ids(p)).sort(),['europa-clipper','juice']);
      await act('#clearFilters');
      await choose('Agency','CNSA');
      await choose('Target','日地L2'); await count(1);
      assert.deepEqual(await ids(p),['change-6']);
      await choose('Status','状态存疑'); await count(1);
      await choose('Status','全部状态');
      await choose('Target','月球'); await count(5);
      assert.deepEqual(await getRows(p),expected(m=>m.agency.includes('CNSA') && m.group==='月球'));
      await choose('Status','运行中'); await count(1);
      assert.deepEqual(await ids(p),['queqiao-2']);
      await p.fill('#search','火星'); await count(0);
      await p.fill('#search','');
      await choose('Status','全部状态');
      await choose('Agency','CAS'); await count(2);
      assert.deepEqual(await getRows(p),expected(m=>m.agency.includes('CAS') && m.group==='月球'));
      await p.waitForTimeout(450);
      await shot(p,name+'-双星');
      await choose('Agency','全部机构'); await choose('Target','全部目标');
      await p.fill('#search','嫦娥六号'); await count(1);
      assert.deepEqual(await ids(p),['change-6']);
      await p.fill('#search','中国'); await count(10);
      record.chinaSearch=await getRows(p);
      assert.deepEqual(record.chinaSearch,expected(cn));
      record.lander=await missionLines(p.locator('[data-id=change-4] .nm'));
      assert.ok(record.lander.some(s=>s.includes('嫦娥四号')) && record.lander.some(s=>s.includes('玉兔二号')),JSON.stringify(record.lander));
      await p.locator('[data-id=change-4]').evaluate(el=>el.scrollIntoView({block:'center'}));
      await p.waitForTimeout(500);
      await shot(p,name+'-中国搜索');
      await p.fill('#search','天问'); await count(2);
      assert.deepEqual(await getRows(p),expected(m=>m.name_zh.startsWith('天问')));
      await act('[data-tab=bodies]');
      assert.deepEqual(await getRows(p),expected(m=>m.name_zh.startsWith('天问')));
      await p.fill('#search',''); await count(29,29);
      await act('[data-tab=probes]');
      await count(51);
      pass('机构、目标、状态联合筛选及清空、搜索、跨标签页计数');
      assert.deepEqual(await getRows(p),current);
      await choose('Target','日地L2'); await count(5);
      record.l2=await ids(p);
      assert.deepEqual(record.l2,['roman','spektr-rg','change-6','jwst','euclid']);
      await p.waitForSelector('[data-id=change-6] img.ok');
      await shot(p,name+'-日地L2');
      for(const id of ['change-6','spektr-rg']){
        const row='[data-id="'+id+'"]';
        assert.equal(await p.locator(row+' .dist').textContent(),'约 150 万公里');
        await act(row);
        if(mobile){
          await p.waitForSelector('#detail.peek #probeSummary');
          assert.doesNotMatch(await p.locator('#probeSummary').innerText(),/光行时/);
          await act('#toggleDetail');
        }
        await p.waitForSelector('#detail.open [data-photo="'+id+'"]');
        assert.equal(await p.locator(row).getAttribute('aria-pressed'),'true');
        await act('.tlinks [data-body=sel2]');
        assert.deepEqual(await p.locator('.plist button').evaluateAll(bs=>bs.map(b=>b.dataset.probe)),record.l2);
        await act('.plist [data-probe="'+id+'"]');
        await p.waitForSelector('#detail.open [data-photo="'+id+'"]');
        assert.ok(p.url().endsWith('#probe='+id));
        assert.equal(await p.locator('#detailBody .big-stats').count(),0);
        if(id==='change-6'){
          assert.match(await p.locator('#detailBody').innerText(),/2026 年 4 月 21 日.*当时状态正常/);
          assert.equal(await p.locator('.timeline time').last().textContent(),'2026-04-21');
        }
        await p.waitForFunction(id=>{
          const s=window.atlas.scene;
          return s.selected===id && s.view==='earth' && !s.tween &&
            s.probeObjs.get(id).earthLabel.element.classList.contains('sel');
        },id);
        await shot(p,name+'-'+id);
        // 再次从任务跳到天体，用返回按钮恢复上一张卡。
        await act('.tlinks [data-body=sel2]');
        await p.waitForSelector('#detail.open .body-hero');
        assert.ok(p.url().endsWith('#body=sel2'));
        await act('#backDetail');
        await p.waitForSelector('#detail.open:not(.peek) [data-photo="'+id+'"]');
        assert.ok(p.url().endsWith('#probe='+id));
        await p.goBack();
        await p.waitForSelector('#detail.open',{state:'hidden'});
        if(mobile)await p.waitForSelector('#listPanel.open');
      }
      await choose('Target','全部目标');
      pass('日地 L2 同点两项分别经列表、资料卡选择及返回，标记和约数正确');
      if(w===412 || w===1600){
        await act('[data-tab=bodies]');
        await act('li[data-id="body:moon"]');
        await p.waitForSelector('.body-hero');
        const targets=m=>[m.target_body??[]].flat();
        const moon=source.missions.filter(m=>targets(m).includes('moon')).sort((a,b)=>
          Number(targets(b)[0]==='moon')-Number(targets(a)[0]==='moon') || a.position.dist_earth_km-b.position.dist_earth_km);
        record.moon=await p.locator('.plist button').evaluateAll(bs=>bs.map(b=>b.dataset.probe));
        assert.deepEqual(record.moon,moon.map(m=>m.id));
        await p.locator('.plist [data-probe=change-4]').scrollIntoViewIfNeeded();
        assert.ok((await missionLines(p.locator('.plist [data-probe=change-4] .nm'))).some(s=>s.includes('玉兔二号')));
        await p.waitForTimeout(450);
        await shot(p,name+'-月球关联');
        await p.goBack();
        if(mobile)await p.waitForSelector('#listPanel.open');
        pass('月球关联按主目标及地距排序、资料卡返回');
      }
      if(mobile){
        await p.goBack();
        await p.waitForSelector('#listPanel.open',{state:'hidden'});
      }
      await p.goto('about:blank');
      await p.goto(url+'#probe=change-6');
      await ready(p);
      await p.waitForSelector('#detail.open [data-photo=change-6]');
      assert.equal(await p.locator('[data-id=change-6].sel').count(),1);
      assert.equal(await p.locator('.d-sec h3 small').last().textContent(),'日期为北京时间');
      pass('嫦娥六号轨道器深链接与北京时间');
      assert.deepEqual(errors,[]);
      assert.deepEqual(requests.filter(r=>r.status>=400||r.failure),[]);
      record.ok=true;
    }catch(e){
      record.error=e.stack;process.exitCode=1;
      await shot(p,'调试-'+name).catch(()=>{});
    }finally{
      records.push(record);
      console.log(name,record.ok||record.error?.slice(0,420));
      save(preset.length?'ui-part':'ui',records);
      await context.close();
    }
  }
  assert.ok(records.length,'未匹配任何测试尺寸');
  if(!preset.length){
    const {context,page}=await open(browser,1600,782);
    await page.goto(url+'#probe=voyager-1');
    await ready(page);
    assert.ok(await page.locator('[data-id=voyager-1].sel').count());
    assert.equal(await page.locator('.d-sec h3 small').last().textContent(),'日期为 UTC');
    await page.waitForTimeout(680);
    await shot(page,'1600x782-旅行者一号');
    await context.close();
    save('deep-link',{id:'voyager-1',ok:true});
  }
} finally {await browser.close()}
