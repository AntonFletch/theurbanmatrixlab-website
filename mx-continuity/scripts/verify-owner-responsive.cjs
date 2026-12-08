/* Browser-only responsive regression test. No live accounts, secrets, or network writes. */
const {chromium}=require('playwright');
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=process.cwd(),origin='https://theurbanmatrixlab.com';
const ownerId='11111111-1111-4111-8111-111111111111',ticketId='22222222-2222-4222-8222-222222222222',leadId='33333333-3333-4333-8333-333333333333';
const at='2026-12-07T12:00:00Z';
const profile={id:ownerId,role:'admin',Full_Name:'Synthetic QA owner',Email:'owner@example.invalid'};
const membership={user_id:ownerId,role:'origin',active:true};
const tables={
 profiles:[profile],
 veil_memberships:[membership],
 mx_project_inquiries:[{id:leadId,is_test:true,business_name:'Synthetic QA',contact_name:'QA',contact_email:'qa@example.invalid',package_interest:'Basic — $89 setup',project_details:'Requested add-ons (inquiry only; final quote required):\n• Domain Connection — $39 setup\n• Monthly Add-on Check-In — $15/month per website',status:'new',created_at:at}],
 veil_support_tickets:[{id:ticketId,ticket_code:'TKT-TEST000001',subject:'Synthetic support test',requester_name:'QA',requester_email:'qa@example.invalid',description:'Synthetic only',priority:'normal',source:'client_portal',status:'open',created_at:at}],
 veil_invoices:[{id:'44444444-4444-4444-8444-444444444444',invoice_no:'QA-MXC-FIXTURE',status:'paid',amount_cents:8900,created_at:at}]
};
const fixtureSdk='const tables='+JSON.stringify(tables)+'; export function createClient(){const user={id:'+JSON.stringify(ownerId)+',email:"owner@example.invalid"};const saved=[];return {async rpc(name,args){if(name==="mx_list_invoice_drafts")return {data:saved.filter(x=>x.inquiry_id===args.p_inquiry_id),error:null};if(name==="mx_save_invoice_draft"){const old=saved.find(x=>x.id===args.p_request_id);if(old)return {data:old,error:null};const r=await this.rpc("mx_combined_invoice_draft",args);if(r.error)return r;const record={id:args.p_request_id,inquiry_id:args.p_inquiry_id,is_test:true,created_at:"2026-12-08T00:00:00Z",manifest:r.data};saved.push(record);return {data:record,error:null};}if(name!=="mx_combined_invoice_draft")return {error:{message:"unexpected RPC"}};if(args.p_package!=="basic"||args.p_addons.length!==2||!args.p_addons.includes("domain-connection")||!args.p_addons.includes("monthly-add-on-check-in"))return {error:{message:"fixture mismatch"}};const line=(code,name,quantity,unit_cents,pricing_kind)=>({code,name,quantity,unit_cents,pricing_kind,line_total_cents:quantity*unit_cents});const care=args.p_care_requested,qty=args.p_website_count;return {data:{status:"draft_only",currency:"usd",payment_authorized:false,third_party_fees_excluded:true,setup_estimate_cents:12800,promotion_pending:false,promotion_addon_id:"domain-connection",promotion_discount_cents:390,setup_after_promotion_cents:12410,monthly_estimate_cents:(care?2500:0)+qty*1500,setup_is_starting:false,blockers:["written_scope_approval_required","payment_disabled","check_in_consent_required",...(care?["care_consent_required"]:[])],setup_lines:[line("matrix-continuity-setup-89","Basic",1,8900,"fixed"),line("mx-addon-domain-connection","Domain",1,3900,"fixed")],monthly_lines:[...(care?[line("matrix-continuity-basic-25","Care",1,2500,"recurring")]:[]),line("mx-addon-monthly-add-on-check-in","Check-in",qty,1500,"recurring")]},error:null}},auth:{getUser:async()=>({data:{user},error:null}),getSession:async()=>({data:{session:{user,access_token:"synthetic-only"}},error:null}),signOut:async()=>({error:null})},from(table){return {select(){return this},order(){return this},limit(){return Promise.resolve({data:tables[table]||[],error:null})}}}}}';
(async()=>{
 const browser=await chromium.launch();
 const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
 const results=[];
 try{
 await context.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url());
  if(u.origin==='https://esm.sh'&&u.pathname.includes('@supabase/supabase-js@2.118.0'))return route.fulfill({status:200,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:fixtureSdk});
  if(u.hostname==='xdaxbueyftyljsrhabpx.supabase.co'){
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,apikey,accept','access-control-allow-methods':'GET,OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
   if(request.method()!=='GET')return route.abort();
   if(request.headers().authorization!=='Bearer synthetic-only')return route.fulfill({status:401,headers});
   const table=u.pathname.split('/').pop();
   return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(tables[table]||[])});
  }
  if(request.method()!=='GET'||u.origin!==origin)return route.abort();
  const filename=path.resolve(root,'.'+decodeURIComponent(u.pathname)+(u.pathname.endsWith('/')?'index.html':''));
  if(!filename.startsWith(root+path.sep)||!fs.existsSync(filename)||!fs.statSync(filename).isFile())return route.fulfill({status:404,body:'Not found'});
  return route.fulfill({path:filename});
 });
 const page=await context.newPage();
 async function ready(url){
   await page.goto(origin+url,{waitUntil:'domcontentloaded'});
   await page.locator('#app').waitFor({state:'visible',timeout:15000});
   await page.waitForFunction(()=>document.querySelector('#sync-text')?.textContent.includes('Connected sources refreshed'));
 }
 async function layout(w,section){
   await page.waitForTimeout(100);
   const state=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth,visible:[...document.querySelectorAll('[data-section]')].filter(x=>!x.hidden).map(x=>x.dataset.section)}));
   assert.ok(state.scroll<=w+1,'Horizontal overflow '+w+' '+section+' '+JSON.stringify(state));
   assert.deepEqual(state.visible,[section]);
 }
 for(const w of [320,375,390,768,1280]){
   await page.setViewportSize({width:w,height:844});
   await ready('/master.html');
   await layout(w,'overview');
   assert.equal(await page.locator('#metric-paid').textContent(),'$0.00');
   assert.equal(await page.locator('#metric-tickets').textContent(),'1');
   await page.locator('[data-tab="customers"]:has(#metric-tickets)').click();
   await layout(w,'customers');
   assert.equal(await page.locator('#ticket-'+ticketId).count(),1);
   if(w<=760)await page.locator('#mobile-nav').click();
   await page.locator('#sidebar [data-tab="finance"]').click();
   await layout(w,'finance');
   assert.equal(await page.locator('#finance-paid').textContent(),'$0.00');
   assert.equal(await page.locator('#finance-mx').textContent(),'$0.00');
   assert.match(await page.locator('#mx-invoices-list').textContent(),/Test only; excluded from real totals/);
   await ready('/master.html?lead='+leadId+'#customers');
   await layout(w,'customers');
   assert.equal(await page.locator('#lead-'+leadId).evaluate(e=>e.open),true);
   const inquiry=page.locator('#lead-'+leadId);
   await inquiry.getByRole('button',{name:'Review draft quote'}).click();
   await inquiry.getByText('Setup estimate: $128.00',{exact:true}).waitFor();
   assert.match(await inquiry.textContent(),/Optional monthly estimate: \$15\.00/);
   await inquiry.getByText(' Include optional monthly website care in estimate',{exact:false}).locator('input').check();
   assert.match(await inquiry.textContent(),/Optional monthly estimate: \$40\.00/);
   await inquiry.getByRole('button',{name:'Verify itemized draft'}).click();
   await inquiry.getByText('Server-verified itemized draft — not payable.',{exact:true}).waitFor();
   assert.match(await inquiry.textContent(),/Check-in · 1 × \$15\.00 · \$15\.00/);
   const save=inquiry.getByRole('button',{name:'Save nonpayable draft'});
   assert.equal(await save.isEnabled(),true);
   await save.click();
   await inquiry.getByText(/Nonpayable draft saved ·/).waitFor();
   await inquiry.getByText(/TEST ·.*Not payable/).waitFor();
   assert.equal(await save.isDisabled(),true);
   await inquiry.locator('input[value="business-launch-setup"]').check();
   assert.equal(await save.isDisabled(),true);
   assert.equal(await inquiry.getByText('Server-verified itemized draft — not payable.',{exact:true}).count(),0);
   assert.match(await inquiry.textContent(),/Overlapping deliverables selected/);
   assert.match(await inquiry.textContent(),/Setup estimate: Manual quote required/);
   await layout(w,'customers');
   await ready('/master.html?ticket='+ticketId+'#customers');
   await layout(w,'customers');
   assert.equal(await page.locator('#ticket-'+ticketId).evaluate(e=>e.open),true);
   results.push({width:w,ownerOverview:true,ticketNavigation:true,financeIsolation:true,inquiryDeepLink:true,ticketDeepLink:true});
   if(w===390||w===1280)await page.screenshot({path:'qa-screenshots/owner-authenticated-'+w+'.png',fullPage:true,animations:'disabled'});
 }
 fs.writeFileSync('qa-screenshots/owner-responsive.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
