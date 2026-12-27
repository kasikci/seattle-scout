const {chromium}=require('playwright');
const {appendFileSync}=require('node:fs');
const out=process.argv[2]||'.cache/lookup.jsonl';
const runs=Number(process.argv[3]||5);
const url=process.argv[4]||'http://127.0.0.1:18745/';
const original=process.argv.includes('--power');
const eastside=process.argv.includes('--expansion')?require('./expansion.json'):
  process.argv.includes('--eastside')?require('./eastside.cjs'):null;
const query=process.argv[5] && !process.argv[5].startsWith('--') ? process.argv[5] : '5614 22nd Ave NW';

// Hold only service names and timing data, never addresses or query strings.
function resource(url) {
  const path=new URL(url).pathname;
  if (path.includes('/places/') || path.includes('/addresses/') || path.includes('/data/eastside/')) return 'address';
  if (/\/data\/\d+-\d+\.json$/.test(path)) return 'tile';
  if (path.endsWith('/query')) return path.includes('WinterWeather')?'snow':'water';
  return path.split('/').pop()||'html';
}

async function run(browser,trial) {
  const [city,address]=eastside?eastside[(trial-1)%eastside.length]:[null,query];
  const page=await browser.newPage({viewport:{width:1366,height:900},timezoneId:'America/Los_Angeles'});
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  let bytes=0, siteBytes=0, requests=0;
  const siteRequests=new Set();
  let cache={},feedCache=[];
  cdp.on('Network.responseReceived',({requestId,response:r})=>{
    const label=resource(r.url);
    if(new URL(r.url).origin!==new URL(url).origin) {
      if(r.fromDiskCache || r.fromServiceWorker) feedCache.push(label);
      return;
    }
    siteRequests.add(requestId);
    const header=name=>Object.entries(r.headers).find(([key])=>key.toLowerCase()===name)?.[1];
    cache[label]=r.fromDiskCache?'browser':header('x-cache')||'unreported';
  });
  cdp.on('Network.loadingFinished',event=>{
    if (siteRequests.delete(event.requestId)) siteBytes+=event.encodedDataLength;
    bytes+=event.encodedDataLength;
    requests++;
  });
  page.on('pageerror',error=>console.error('Script error:',error.message));
  page.on('requestfailed',r=>console.error('Failed request',new URL(r.url()).hostname,r.failure()?.errorText));
  for (const mode of ['cold','repeat']) {
    bytes=siteBytes=requests=0;
    siteRequests.clear();
    cache={};
    feedCache=[];
    const data={trial,mode,utc:new Date().toISOString(),chrome:browser.version()};
    if (city) data.city=city;
    const start=performance.now();
    const elapsed=()=>Math.round(performance.now()-start);
    await page.goto(url,{waitUntil:'commit'});
    const input=page.locator('#address');
    await page.locator('.check:enabled').waitFor();
    await input.click();
    data.ready=elapsed();
    data.readyBytes=bytes;
    await page.evaluate(original=>{
      const finished={};
      const statuses={};
      const first={},firstStatuses={},snapshotAges={},values={},changed=[];
      const o=new MutationObserver(()=>{
        if (original) {
          const box=document.querySelector('#result .status');
          if (box && !finished.power) {
            finished.power=performance.now();
            statuses.power=box.matches('.outage, .clear')?'ready':'unknown';
          }
          return;
        }
        for (const el of document.querySelectorAll('.service .value')) {
          const key=el.closest('button').dataset.id;
          const state=el.dataset.state;
          if (!['ready','unknown'].includes(state)||key in finished) continue;
          const value=el.firstChild?.textContent;
          if (!(key in first)) {
            first[key]=performance.now();
            firstStatuses[key]=state;
            values[key]=value;
            if (el.dataset.snapshot) snapshotAges[key]=Date.now()-Number(el.dataset.snapshot);
          }
          if (el.dataset.snapshot) continue;
          if (values[key]!==value) changed.push(key);
          finished[key]=performance.now();
          statuses[key]=state;
        }
      });
      o.observe(document.querySelector(original?'#result':'.services'),{subtree:true,attributes:true,childList:true});
      window.readTimings=()=>({first,firstStatuses,snapshotAges,changed,finished,statuses,now:performance.now()});
    },original);
    await page.evaluate(()=>{
      const choices=document.querySelector('[role=listbox]');
      if(!choices) return;
      const observer=new MutationObserver(()=>{
        if(!choices.querySelector('[role=option]') || !choices.getClientRects().length) return;
        window.optionShown=performance.now();
        observer.disconnect();
      });
      observer.observe(choices.parentNode,{childList:true,attributes:true,subtree:true});
    });
    // Search with the mailing city but require the actual jurisdiction below.
    await input.fill(city?address+', '+city.split(' (')[0]:address);
    const choice=page.getByRole('option').first();
    await choice.waitFor({state:'visible',timeout:5000});
    data.match=elapsed();
    if(!(await choice.innerText()).toLowerCase().startsWith(address.toLowerCase()+',')) throw Error('Wrong match');
    if(city && !(await choice.innerText()).includes(', '+city+',')) throw Error('Wrong Eastside city');
    await choice.click();
    await page.waitForFunction(n=>Object.keys(window.readTimings().finished).length===n,original?1:9,{timeout:45000});
    const {first,firstStatuses,snapshotAges,changed,finished,statuses,now}=await page.evaluate(()=>window.readTimings());
    const total=elapsed();
    const times=entries=>Object.fromEntries(Object.entries(entries).map(([id,t])=>[id,Math.round(total-now+t)]));
    if (!original) {
      data.firstServices=times(first);
      data.firstStatuses=firstStatuses;
      data.firstAll=Math.max(...Object.values(data.firstServices));
      data.snapshotAges=snapshotAges;
      data.changed=changed;
    }
    data.services=times(finished);
    data.statuses=statuses;
    data.all=Math.max(...Object.values(data.services));
    data.bytes=bytes;
    data.siteBytes=siteBytes;
    data.requests=requests;
    const trace=await page.evaluate(()=>({
      option:window.optionShown,
      files:[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')]
        .map(r=>[r.name,r.startTime,r.responseStart,r.responseEnd]),
    }));
    const relative=ms=>Math.round(total-now+ms);
    if(trace.option) data.visible=relative(trace.option);
    data.network=trace.files.map(([name,start,response,end])=>
      [resource(name),relative(start),response?relative(response):null,relative(end)]);
    data.cache=cache;
    data.feedCache=feedCache;
    if(trial===1 && !original) {
      console.log(await page.locator('.services').innerText());
      await page.screenshot({path:'.cache/overview.jpg',quality:85,fullPage:true});
    }
    appendFileSync(out,JSON.stringify(data)+'\n');
    console.log(trial,mode,data.ready,data.match,data.firstAll,data.all,data.snapshotAges,bytes,Object.keys(statuses).filter(k=>statuses[k]!=='ready'));
  }
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {for(let n=1;n<=runs;n++) await run(browser,n);}
  finally {await browser.close();}
})();
