import {launch,open,save,out,snapshot} from './browser.mjs';
const live=process.argv.includes('--public');
const urls=live?{public:'https://xinghespace.cn/'}:{base:'http://127.0.0.1:14174/',preview:'http://127.0.0.1:4174/'};
const profile=live?null:{offline:false,latency:140,downloadThroughput:250000,uploadThroughput:100000};
const rows=[];
for(const [w,h] of [[360,632],[1600,782]]) for(let i=1;i<=Number(process.env.ROUNDS||5);i++){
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
        rows.push(row);save(live?'public':'paired',rows);
        console.log(name,w,i,visit,row.status,row.ready,row.tex,row.errors.length,row.error||'');
        if(i===1 && visit==='cold' || row.error) await page.screenshot({path:out+'/'+name+'-'+w+'-'+i+'-'+visit+'.png'});
      }
    }finally{await browser.close()}
  }
}
