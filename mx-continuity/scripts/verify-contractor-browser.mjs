import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try {
 for(const width of [320,360,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<=430,hasTouch:width<=430,deviceScaleFactor:1});
  try{
   const page=await context.newPage(),errors=[],external=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(/^https?:/i.test(r.url()))external.push(r.url())});
   await page.goto(new URL('../operations/contractor-demo.html',import.meta.url).href);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'horizontal overflow '+width);
   await page.locator('#question').selectOption('estimate');
   assert.match(await page.locator('#answer').innerText(),/Choose your service/);
   await page.locator('#service').selectOption('Exterior repairs');
   await page.locator('#urgency').selectOption('Within a week');
   await page.locator('#visit').selectOption('Flexible');
   await page.locator('#demo button[type=submit]').click();
   assert.match(await page.locator('#staff-state').innerText(),/pending/);
   assert.equal(await page.locator('#ack').isDisabled(),true);
   await page.locator('#consent').check();
   await page.locator('#ack').click();
   assert.match(await page.locator('#message').innerText(),/not an estimate/);
   await page.locator('#ack').click();
   assert.match(await page.locator('#message').innerText(),/blocked/);
   assert.equal(await page.locator('#slot option').filter({hasText:'unavailable'}).isDisabled(),true);
   await page.locator('#slot').selectOption('Sample Monday · 9 AM');
   await page.locator('#confirm').click();
   assert.match(await page.locator('#staff-state').innerText(),/confirmed/);
   await page.locator('#reminder').click();
   assert.match(await page.locator('#message').innerText(),/No real booking/);
   await page.locator('#consent').uncheck();
   assert.equal(await page.locator('#reminder').isDisabled(),true);
   await page.locator('#cancel-book').click();
   assert.match(await page.locator('#staff-state').innerText(),/cancelled/);
   await page.locator('#demo button[type=reset]').click();
   assert.match(await page.locator('#staff-state').innerText(),/Create a sample request/);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   console.log(width+'px: PASS');
  }finally{await context.close()}
 }
}finally{await browser.close()}
