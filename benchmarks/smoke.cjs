// Deterministic UI checks only. The timing scripts never intercept requests.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const url=process.argv[2]||'http://127.0.0.1:18744/';

// Use the packed page and real browser fetch rules. Intercept every request
// so this check cannot add a visit or contact a live service.
async function checkVisit(browser) {
  const page=await browser.newPage();
  const hits=[];
  await page.route('**/*',route=>{
    const request=route.request();
    if(request.isNavigationRequest()) return route.fulfill({path:'dist/index.html'});
    if(new URL(request.url()).hostname.endsWith('.goatcounter.com')) hits.push(request);
    return route.abort();
  });
  await page.addInitScript(()=>Object.defineProperty(navigator,'webdriver',{value:false}));
  const sent=page.waitForRequest('https://seattlescout.goatcounter.com/count?p=/',{timeout:4500});
  await page.goto('https://seattle.bariskasikci.org/?example=private#fragment');
  const request=await sent;
  assert.equal(request.method(),'GET');
  assert.equal(request.postData(),null);
  const headers=await request.allHeaders();
  assert.equal(headers.cookie,undefined);
  assert.equal(headers.referer,undefined);
  assert.equal(hits.length,1);
  await page.close();
}

async function verify(browser,width) {
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,
    colorScheme:width===320?'dark':'light',timezoneId:'America/Los_Angeles'});
  const page=await context.newPage();
  const errors=[], requests=[];
  let offline=false, waterRequests=0;
  page.setDefaultTimeout(4500);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{
    if (/content security policy/i.test(msg.text())) errors.push(msg.text());
  });
  page.on('request',req=>requests.push(decodeURIComponent(req.url())));
  let hold=Promise.withResolvers();
  // Keep the all-ready fixture independent of gaps in SDOT's update schedule.
  await page.route('**/data/city.json',async route=>{
    const city=await (await route.fetch()).json();
    city.times.potholes=Date.now();
    await route.fulfill({json:city});
  });
  await page.route('**/data/reports.json*',route=>route.fulfill({json:{
    at:Date.now()-90000,power:[{id:13,lastUpdatedTime:1,box:[1000,2000,1100,2100]}],water:{features:[]},snow:Array(3).fill({features:[]}),
  }}));
  await page.route(/^https:/,async route=>{
    const url=route.request().url();
    if(url.includes('WaterOutage')) waterRequests++;
    const headers={'Access-Control-Allow-Origin':'*'};
    if(!offline && url.endsWith('/scl/map/events')) {
      return route.fulfill({json:[{id:100,lastUpdatedTime:1}],headers});
    }
    await hold.promise;
    if(offline) return route.abort();
    const rings=[[[0,0],[1,1],[1,0]]];
    return route.fulfill({json:url.endsWith('/polygons')?{rings}:{features:[]},headers});
  });
  const input=page.locator('#address');
  const message=page.locator('.message');
  const places=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('seattle-lookup:places'))||[]);
  const firstPlace='5614 22nd Ave NW, Seattle, WA 98107';
  const secondPlace='400 Broad St, Seattle, WA 98109';
  const overflow=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow at '+width);
  const ready=()=>page.waitForFunction(()=>document.querySelectorAll('.value[data-state="ready"]:not([data-snapshot])').length===9);
  const preload=page.waitForRequest(req=>req.url().includes('utilisocial.io/'),{timeout:2500});
  await page.goto(url);
  await preload;
  const saveNote=page.locator('#save-note');
  assert.equal(await saveNote.innerText(),'Saved only in this browser');
  await page.locator('.how').click();
  assert.match(await page.locator('#sl-fly').innerText(),/Anyone using this browser profile can see them/);
  assert.match(await page.locator('#sl-fly').innerText(),/GoatCounter estimates visits without cookies/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.value[data-state="idle"]').count(),9);
  await page.locator('.check').click();
  assert.match(await message.innerText(),/house number/);
  await input.fill('999999 Nowhere Rd');
  await input.press('Enter');
  await page.getByText(/No match/).waitFor();
  const tiles=()=>requests.filter(u=>/\/data\/\d+-\d+\.json/.test(u));
  await input.fill('');
  await input.pressSequentially('5614 2',{delay:45});
  await page.getByRole('option').first().waitFor();
  assert.equal(tiles().length,0,'ambiguous input requests no area');
  assert.equal(requests.filter(u=>u.includes('/places/')).length,2,'only the invalid and final number groups are needed');
  await input.fill('5614 22nd Ave NW');
  await page.getByRole('option',{name:firstPlace}).first().waitFor();
  assert.equal(tiles().length,1,'an exact match starts the area download before selection');
  const shapes=()=>requests.filter(u=>u.endsWith('/polygons')).length;
  assert.equal(shapes(),1,'a missing live boundary starts before selection');
  assert.deepEqual(await places(),[],'invalid searches and suggestions are never saved');
  if (width>=600 || width===320) {
    if(width>=600) await input.press('ArrowDown');
    await input.press('Enter');
  } else await page.getByRole('option').first().tap();
  const provisional=()=>page.waitForFunction(()=>document.querySelectorAll('.value[data-snapshot]').length===3);
  await provisional();
  assert.match(await page.locator('[data-id=power] .value').innerText(),/As of.*Updating/);
  hold.resolve();
  await ready();
  assert.equal(requests.filter(u=>u.endsWith('/scl/map/events')).length,1,'one power feed per check');
  assert.equal(tiles().length,1,'selection reuses the pending area download');
  assert.equal(requests.filter(u=>u.includes('/outage-index.json')).length,0,'no full polygons for excluded areas');
  assert.equal(requests.filter(u=>u.includes('/boundaries.json')).length,0,'prechecked coverage skips the map');
  for(const file of ['city.json','reports.json']) {
    assert.equal(requests.filter(u=>u.includes('/'+file)).length,1,'one request for '+file);
  }
  assert.equal(shapes(),1,'confirmation shares the same missing boundary');
  assert.equal(waterRequests,1,'preloaded water report is reused');
  assert.equal(requests.filter(u=>u.includes('WinterWeather_AVL')).length,3,'one request per snow layer');
  assert.equal(await input.inputValue(),'5614 22nd Ave NW');
  assert.deepEqual(await places(),[firstPlace],'selecting a match saves it without a bookmark click');
  assert.equal(await page.locator('.mark').getAttribute('aria-pressed'),'true');
  assert.match(await page.locator('[data-id=council] .value').innerText(),/District 6/);
  await overflow();
  if(width<600) await page.screenshot({path:'.cache/mobile-'+width+'.png',fullPage:true});
  for (const card of await page.locator('.service').all()) {
    await card.click();
    await page.locator('.detail h2').waitFor();
    assert.match(await page.locator('.detail a').first().getAttribute('href'),/^https:\/\//);
    await overflow();
    if(width>=800) {
      await page.locator('.rail [data-id=bins]').click();
      assert.match(await page.locator('.detail').innerText(),/Recycling/);
    }
    await page.locator('.back').click();
  }
  await page.reload();
  assert.equal(await input.inputValue(),firstPlace);
  await page.locator('.saved-button').click();
  await page.locator('#sl-fly .place').click();
  await ready();
  assert.deepEqual(await places(),[firstPlace],'reopening a place does not duplicate it');
  assert.equal(await page.locator('.mark').getAttribute('aria-pressed'),'true');
  await page.locator('.mark').click();
  assert.equal(await message.innerText(),'Removed from this browser profile.');
  await page.locator('.saved-button').click();
  assert.deepEqual(await places(),[]);
  assert.match(await page.locator('#sl-fly').innerText(),/automatically/);
  assert.match(await page.locator('#sl-fly').innerText(),/only in this browser profile/);
  await page.keyboard.press('Escape');
  const powerRequests=()=>requests.filter(u=>u.endsWith('/scl/map/events')).length;
  const before=powerRequests();
  const initial=waterRequests;
  assert.ok(initial>=2);
  offline=true;
  await page.locator('.check').click();
  await page.waitForFunction(()=>document.querySelectorAll('.value[data-state=unknown]').length===3,null,{timeout:4500}).catch(async e=>{
    console.log(waterRequests,initial,await page.locator('.value').evaluateAll(nodes=>nodes.map(el=>[el.dataset.state,el.textContent])),errors);
    throw e;
  });
  assert.equal(waterRequests,initial+1);
  assert.equal(powerRequests(),before+1,'Check again bypasses the preloaded response');
  assert.equal(await page.locator('.value[data-state=ready]').count(),6);
  assert.equal(await page.locator('.value.good').count(),0);
  const unavailable=page.locator('.value[data-state=unknown]');
  assert.ok(await unavailable.evaluateAll(nodes=>nodes.every(el=>{
    const marker=getComputedStyle(el,'::before');
    return marker.content!=='none' && marker.borderStyle==='solid' && marker.backgroundColor==='rgba(0, 0, 0, 0)';
  })),'unknown results have a hollow marker distinct from a filled outage alert');
  const color=el=>getComputedStyle(el).color;
  const amber=await unavailable.first().evaluate(color);
  assert.notEqual(amber,await page.locator('[data-id=council] .value').evaluate(color));
  await unavailable.first().click();
  assert.equal(await page.locator('.detail h2').evaluate(color),amber);
  assert.ok(await page.locator('.detail .note').innerText());
  await page.locator('.back').click();
  assert.deepEqual(await places(),[],'refresh leaves a removed place forgotten');
  hold=Promise.withResolvers();
  await input.fill('400 Broad St Apt 204');
  await input.press('Enter');
  await provisional();
  hold.resolve();
  await page.waitForFunction(()=>document.querySelectorAll('.value[data-state=unknown]').length===3);
  assert.equal(await page.locator('.value[data-snapshot],.value.good').count(),0,'failed checks replace provisional answers');
  await page.locator('[data-id=council] .value[data-state=ready]').waitFor();
  assert.match(await page.locator('[data-id=council] .value').innerText(),/District 7/);
  assert.deepEqual(await places(),[secondPlace],'store the matched street without unit details');
  await input.fill('5614 22nd Ave NW');
  await input.press('Enter');
  await page.locator('[data-id=council] .value[data-state=ready]').waitFor();
  assert.deepEqual(await places(),[firstPlace,secondPlace]);
  await page.reload();
  await page.locator('.saved-button').click();
  await page.getByRole('button',{name:'Forget '+firstPlace}).click();
  assert.deepEqual(await places(),[secondPlace]);
  assert.equal(await input.inputValue(),secondPlace);
  await page.locator('#sl-fly .place').click();
  await page.locator('[data-id=council] .value[data-state=ready]').waitFor();
  await page.locator('.saved-button').click();
  await page.getByRole('button',{name:'Forget '+secondPlace}).click();
  assert.equal(await page.locator('.mark').getAttribute('aria-pressed'),'false');
  await page.reload();
  assert.equal(await input.inputValue(),'');
  if (width===1366) {
    // Another tab can save a place while this one is still open.
    const other=await context.newPage();
    await other.goto(url);
    await other.evaluate(label=>localStorage.setItem('seattle-lookup:places',JSON.stringify([label])),firstPlace);
    await other.close();
    await input.fill('400 Broad St');
    await input.press('Enter');
    await page.locator('[data-id=council] .value[data-state=ready]').waitFor();
    assert.deepEqual(await places(),[secondPlace,firstPlace],'keep places from other tabs');
    const privacy=page.getByRole('checkbox',{name:'Private mode'});
    await privacy.check();
    assert.equal(await saveNote.innerText(),'Saving paused in this tab');
    assert.equal(await input.inputValue(),'');
    assert.ok(await page.locator('.saved-button').isHidden());
    await input.fill('5614 22nd Ave NW');
    await input.press('Enter');
    await page.locator('[data-id=council] .value[data-state=ready]').waitFor();
    assert.ok(await page.locator('.mark').isHidden());
    assert.deepEqual(await places(),[secondPlace,firstPlace]);
    await page.reload();
    assert.ok(await privacy.isChecked());
    assert.equal(await saveNote.innerText(),'Saving paused in this tab');
    assert.equal(await input.inputValue(),'');
    await privacy.uncheck();
    assert.equal(await saveNote.innerText(),'Saved only in this browser');
    await page.locator('.saved-button').click();
    const clear=page.getByRole('button',{name:'Clear all saved addresses'});
    page.once('dialog',d=>d.dismiss());
    await clear.click();
    assert.deepEqual(await places(),[secondPlace,firstPlace]);
    page.once('dialog',d=>d.accept());
    await clear.click();
    assert.deepEqual(await places(),[]);
    await page.reload();
    assert.equal(await input.inputValue(),'');
    await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('Storage blocked');}}));
    offline=false;
    await page.reload();
    await input.fill('5614 22nd Ave NW');
    await input.press('Enter');
    await ready();
    assert.equal(await page.locator('.mark').getAttribute('aria-pressed'),'false');
    assert.match(await message.innerText(),/blocked/);
  }
  assert.ok(requests.every(u=>!/5614|22nd|Broad St|Nowhere/i.test(u)),'street leaked in request');
  assert.ok(requests.every(u=>!u.includes('goatcounter.com')),'automated previews must not count as visits');
  assert.deepEqual(errors,[]);
  console.log('Passed at '+width+'px');
  await context.close();
}
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    await checkVisit(browser);
    for(const width of [1366,390,320]) await verify(browser,width);
  }
  finally {await browser.close();}
})();
