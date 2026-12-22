const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    for(const width of [1366,390]) {
      const page=await browser.newPage({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      const response=await page.goto('http://seattle.bariskasikci.org/');
      assert.equal(response.status(),200);
      assert.equal(page.url(),'https://seattle.bariskasikci.org/');
      assert.equal(await page.locator('h1').innerText(),'Services near you');
      const address=page.locator('#address');
      await address.fill('5614 22nd Ave NW');
      const option=page.getByRole('option').first();
      if(width===390) await option.tap(); else await option.click();
      await page.waitForFunction(()=>document.querySelectorAll('.value[data-state=ready]:not([data-snapshot])').length===9);
      assert.equal(await page.locator('.mark').getAttribute('aria-pressed'),'true');
      await page.screenshot({path:'.cache/published-'+width+'.png',fullPage:true});
      await page.locator('.service[data-id=council]').click();
      assert.match(await page.locator('.detail').innerText(),/District 6/);
      await page.reload();
      assert.match(await address.inputValue(),/5614 22nd Ave NW/);
      await page.locator('.saved-button').click();
      await page.getByRole('button',{name:/^Forget 5614 22nd Ave NW/}).click();
      await page.reload();
      assert.equal(await address.inputValue(),'');
      const privacy=page.getByRole('checkbox',{name:'Private mode'});
      await privacy.check();
      await address.fill('5614 22nd Ave NW');
      await page.getByRole('option').first().click();
      await page.locator('[data-id=council] .value[data-state=ready]').waitFor();
      assert.equal(await page.locator('.mark').isHidden(),true);
      await page.reload();
      assert.equal(await privacy.isChecked(),true);
      assert.equal(await address.inputValue(),'');
      await privacy.uncheck();
      await address.fill('5614 22nd Ave NW');
      await page.getByRole('option').first().click();
      await page.locator('.saved-button').click();
      page.once('dialog',d=>d.accept());
      await page.getByRole('button',{name:'Clear all saved addresses'}).click();
      await page.reload();
      assert.equal(await address.inputValue(),'');
      assert.deepEqual(errors,[]);
      console.log(width+'px passed redirect, nine results, council detail, save, reload, forget, private mode, clear all');
      await page.close();
    }
  }finally{await browser.close();}
})();
