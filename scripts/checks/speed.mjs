import {launch,open,save,out,snapshot} from './browser.mjs';
const live=process.argv.includes('--public');
const urls=live?{public:'https://xinghespace.cn/'}:{base:process.env.BASE_URL || 'http://127.0.0.1:14174/',preview:'http://127.0.0.1:4174/'};
const profile=live?null:{offline:false,latency:140,downloadThroughput:250000,uploadThroughput:100000};
const rows=[];
const sizes=process.argv.includes('--phone')?[[360,632]]:[[360,632],[1600,782]];
for(const [w,h] of sizes) for(let i=1;i<=Number(process.env.ROUNDS||5);i++){
  const order=Object.keys(urls);
  if(i%2===0)order.reverse();
  for(const name of order){
    const browser=await launch();
    try {
      const {page,cdp,errors,requests}=await open(browser,w,h);
      if(profile)await cdp.send('Network.emulateNetworkConditions',profile);
      await cdp.send('Network.clearBrowserCache');
      for(const visit of ['cold','warm']){
        if(visit==='warm')await page.goto('about:blank');
        requests.length=errors.length=0;
        const row={name,url:urls[name],chrome:browser.version(),time:new Date().toISOString(),profile,w,h,i,visit};
        try{
          await page.goto(row.url,{waitUntil:'commit',timeout:45000});
          await page.waitForFunction(()=>window.canUse && /12\/12/.test(document.querySelector('#texProgress .txt')?.textContent)
            || document.querySelector('#loader .ring')?.hidden,null,{timeout:45000});
          await page.waitForTimeout(450);
        }catch(e){row.error=String(e)}
        Object.assign(row,await snapshot(page).catch(()=>({})),{requests:[...requests],errors:[...errors]});
        const prominent = row.timings?.filter(t=>/\/(sun|jupiter|stars_milky_way)\.webp/.test(t.url));
        if(prominent?.length===3)row.prominent=Math.max(...prominent.map(t=>t.end));
        if (!row.ready || !row.tex || row.error || row.errors.length || requests.some(r=>r.failure || r.status>=400))
          process.exitCode=1;
        rows.push(row);save(live?'public':'paired',rows);
        console.log(name,w,i,visit,row.status,row.ready,row.tex,row.errors.length,row.error||'');
        if(i===1 && visit==='cold' || row.error) await page.screenshot({path:out+'/'+name+'-'+w+'-'+i+'-'+visit+'.png'});
      }
    }finally{await browser.close()}
  }
}
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
for(const [width] of sizes) for(const name of Object.keys(urls)) for(const visit of ['cold','warm']){
  const data=rows.filter(row=>row.w===width && row.name===name && row.visit===visit);
  console.log(name,width,visit,'中位数 (ms)',Object.fromEntries(['ready','prominent','tex'].map(
    key=>[key,median(data.map(row=>row[key]))])));
}
