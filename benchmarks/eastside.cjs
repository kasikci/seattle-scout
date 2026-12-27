// Browser checks with public civic buildings. No intercepted network requests.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const cases=[
  ['Bellevue','450 110th Ave NE','Republic Services'],
  ['Redmond','15670 NE 85th St','Recology'],
  ['Kirkland','123 5th Ave','Waste Management'],
  ['Issaquah','130 E Sunset Way','Recology'],
  ['Sammamish','801 228th Ave SE','Republic Services'],
  ['Mercer Island','9611 SE 36th St','Recology'],
];

async function verify(browser,width) {
  const site=new URL(process.argv[2]||'http://127.0.0.1:18744/');
  const url=new URL('/',site);
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,
    colorScheme:width===320?'dark':'light',timezoneId:'America/Los_Angeles'});
  page.setDefaultTimeout(20000);
  const errors=[],requests=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{ if (/content security policy/i.test(msg.text())) errors.push(msg.text()); });
  page.on('request',req=>requests.push(new URL(req.url())));
  const input=page.locator('#address');
  async function check(street,city,area=city) {
    await input.fill(street+', '+city);
    await input.press('Enter');
    await page.waitForFunction(()=>document.querySelectorAll('.service .value[data-state="ready"]').length===9);
    assert.equal(await page.locator('.neighborhood').evaluate(el=>el.firstChild.textContent),area);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  assert.equal((await page.goto(url.href)).status(),200);
  assert.equal(await page.title(),'Seattle Scout · Services near you');
  assert.equal(await page.locator('a[href="/eastside/"]').count(),0);
  assert.equal(await input.inputValue(),'');
  const additions=[
    ['Renton','1055 S Grady Way'],
    ['Renton','17009 140th Ave SE','Renton (unincorporated)'],
    ['Redmond','22845 NE Cedar Park Crescent','Redmond (unincorporated)'],
  ];
  for(const [city,street,area] of additions) await check(street,city,area);
  await page.locator('.saved-button').click();
  await page.locator('.saved-place .place').first().click();
  await page.locator('.service[data-id=school] .value[data-state=ready]').waitFor();
  assert.match(await page.locator('.neighborhood').innerText(),/Redmond \(unincorporated\)/);
  for(const [city,street,hauler] of cases) {
    await check(street,city);
    assert.equal(await page.locator('.service[data-id=bins] .value').innerText(),hauler);
  }
  const shards=requests.filter(u=>u.pathname.startsWith('/places/'));
  assert.equal(shards.length,cases.length+additions.length);
  assert.ok(shards.every(u=>u.origin===site.origin && /^\/places\/\d+\.txt\?v=2$/.test(u.pathname+u.search)));
  assert.ok(requests.every(u=>![...cases,...additions].some(([,street])=>decodeURIComponent(u.href).toLowerCase().includes(street.toLowerCase()))));
  for(const button of await page.locator('.service').all()) {
    await button.click();
    const href=await page.locator('.detail a').first().getAttribute('href');
    assert.match(href,/^https:\/\//);
    if(await button.getAttribute('data-id')==='power') assert.match(href,/pse\.com\/en\/outage\/outage-map/);
    await page.locator('.back').click();
  }
  await page.reload();
  assert.match(await input.inputValue(),/Mercer Island/);
  const privacy=page.locator('#private');
  await privacy.check();
  await check('450 110th Ave NE','Bellevue');
  await page.reload();
  assert.ok(await privacy.isChecked());
  assert.equal(await input.inputValue(),'');
  await privacy.uncheck();
  await page.locator('.saved-button').click();
  assert.match(await page.locator('.saved-place .place').first().innerText(),/Mercer Island/);
  await page.locator('.saved-button').click();
  await page.evaluate(()=>localStorage.setItem('seattle-lookup:eastside',JSON.stringify(['450 110th Ave NE, Bellevue, WA 98004'])));
  await input.fill('400 Broad St, Seattle');
  await input.press('Enter');
  // Seattle cards also appear while the input is being edited. Wait until
  // the actual selection is saved before opening the list on slow networks.
  await page.locator('.mark[aria-pressed="true"]').waitFor();
  assert.equal(await input.inputValue(),'400 Broad St');
  await page.locator('.service[data-id=snow]').waitFor();
  await page.locator('.saved-button').click();
  assert.match(await page.locator('.saved-place .place').first().innerText(),/400 Broad/);
  assert.ok(await page.locator('.saved-place').count()>=7);
  await page.locator('.saved-button').click();
  await check('450 110th Ave NE','Bellevue');
  await page.locator('.saved-button').click();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Clear all saved addresses'}).click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('seattle-lookup:eastside')),null);
  assert.equal(await page.evaluate(()=>localStorage.getItem('seattle-lookup:places')),null);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Nine Eastside lookups, Seattle switch, detail links, private mode and shared saves passed at '+width+'px');
}
module.exports=cases;
if (require.main===module) (async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try { for(const width of [1366,390,320]) await verify(browser,width); }
  finally {await browser.close();}
})();
