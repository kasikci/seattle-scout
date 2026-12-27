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
  const url=new URL('/eastside/',site);
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,
    colorScheme:width===320?'dark':'light',timezoneId:'America/Los_Angeles'});
  page.setDefaultTimeout(7500);
  const errors=[],requests=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{ if (/content security policy/i.test(msg.text())) errors.push(msg.text()); });
  page.on('request',req=>requests.push(new URL(req.url())));
  const input=page.locator('#address');
  async function check(street,city) {
    await input.fill(street+', '+city);
    await input.press('Enter');
    await page.waitForFunction(()=>document.querySelectorAll('.service .value[data-state="ready"]').length===9);
    assert.equal(await page.locator('.neighborhood').evaluate(el=>el.firstChild.textContent),city);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  assert.equal((await page.goto(url.href)).status(),200);
  assert.equal(await page.title(),'Eastside Scout · Services near you');
  assert.equal(await page.locator('.region').getAttribute('href'),'/');
  assert.equal(await input.inputValue(),'');
  for(const [city,street,hauler] of cases) {
    await check(street,city);
    assert.equal(await page.locator('.service[data-id=bins] .value').innerText(),hauler);
  }
  assert.equal(requests.filter(u=>u.pathname.startsWith('/data/')).length,6);
  assert.ok(requests.every(u=>u.origin===site.origin && (u.href===url.href || /^\/data\/eastside\/\d+\.txt\?v=1$/.test(u.pathname+u.search))));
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
  await page.evaluate(()=>localStorage.setItem('seattle-lookup:places',JSON.stringify(['400 Broad St, Seattle, WA 98109'])));
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Clear all saved addresses'}).click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('seattle-lookup:eastside')),null);
  assert.match(await page.evaluate(()=>localStorage.getItem('seattle-lookup:places')),/400 Broad/);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Six Eastside lookups, detail links, private mode and regional saves passed at '+width+'px');
}
module.exports=cases;
if (require.main===module) (async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try { for(const width of [1366,390,320]) await verify(browser,width); }
  finally {await browser.close();}
})();
