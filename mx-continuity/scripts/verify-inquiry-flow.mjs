import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../assets/contact-email.js", import.meta.url), "utf8");
const assert = (condition, why) => { if (!condition) throw Error("MX inquiry flow FAIL: " + why); };
const validIntake={
  enabled:true,
  allowedOrigin:"https://theurbanmatrixlab.com",
  supabaseUrl:"https://xdaxbueyftyljsrhabpx.supabase.co",
  publishableKey:"sb_publishable_test",
  turnstileSiteKey:"1x00000000000000000000AA"
};

function createHarness({ valid=true, consent=true, failFirst=false, intake=validIntake, selected=[], packageKey="basic", token=true }={}) {
  const callbacks = {};
  const buttonCallbacks = {};
  const status = { textContent: "" };
  const fields = {
    contact_name: { value: "QA Visitor" },
    email: { value: "qa@example.invalid" },
    business_name: { value: "MX Internal Form Test" },
    package: { value: "Custom quote", options: [
      { text:"Basic — $89 setup",value:"Basic — $89 setup" },
      { text:"Business — $199 setup",value:"Business — $199 setup" },
      { text:"Continuity — $400 setup",value:"Continuity — $400 setup" },
      { text:"Custom quote",value:"Custom quote" }
    ] },
    description: { value: "Internal UI test only; no real submission.",setCustomValidity(message){this.validationMessage=message;} },
    company_website: { value: "" },
    contact_consent: { checked: consent }
  };
  const form = {
    elements:fields,
    querySelectorAll:()=>selected.map(value=>({value,checked:true})),
    reportValidity:()=>valid&&!fields.description.validationMessage&&(!fields.description.required||!!fields.description.value.trim()),
    addEventListener:(event,fn)=>{const prior=callbacks[event];callbacks[event]=()=>{prior?.();fn();};},
    insertBefore:()=>{}
  };
  const button = {
    disabled:false,textContent:"Submit project inquiry",
    addEventListener:(event,fn)=>{buttonCallbacks[event]=fn;}
  };
  const requests = []; const stored={};
  let ids = 0;
  const location = { search:"?package="+packageKey,origin:"https://theurbanmatrixlab.com",href:"https://theurbanmatrixlab.com/mx-continuity/contact.html" };
  const mock = {
    window:{MX_INTAKE_CONFIG:intake,turnstile:{render:()=>"qa-widget",getResponse:()=>token?"qa-turnstile-token":"",reset:()=>{}}},
    document:{head:{appendChild(script){script.onload?.();}},createElement:()=>({setAttribute(){}}),getElementById(id){
      return {"inquiry-form":form,"email-inquiry-btn":button,"form-status":status}[id]||null;
    }},
    URL,URLSearchParams,location,sessionStorage:{setItem:(k,v)=>stored[k]=v},
    crypto:{randomUUID:()=> `aaaaaaaa-aaaa-4aaa-8aaa-${String(++ids).padStart(12,"0")}`},
    fetch:async (url,options)=>{
      assert(url==="https://xdaxbueyftyljsrhabpx.supabase.co/functions/v1/mx-project-inquiry","unexpected endpoint");
      assert(options.method==="POST","not a POST");
      assert(options.headers["apikey"]?.startsWith("sb_publishable_"),"missing publishable key");
      const payload=JSON.parse(options.body);requests.push(payload);
      if (failFirst && requests.length===1) return {ok:false,status:503,json:async()=>({error:"unavailable"})};
      return {ok:true,status:201,json:async()=>({ok:true,inquiry_id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"})};
    }
  };
  vm.runInNewContext(source,mock,{filename:"assets/contact-email.js"});
  return {form,button,status,fields,requests,location,stored,
    debug:mock.window.__packageDebug,click:()=>buttonCallbacks.click?.(),
    edit:()=>callbacks.input?.()
  };
}

const paused=createHarness({intake:{...validIntake,enabled:false}});
await paused.click();
assert(paused.button.disabled===true,"disabled intake left inquiry button active");
assert(paused.button.textContent==="Online inquiries paused","disabled intake lacks paused state");
assert(paused.status.textContent.includes("Nothing is submitted or saved"),"disabled intake lacks clear notice");
assert(paused.requests.length===0,"disabled intake submitted to backend");

const wrongOrigin=createHarness({intake:{...validIntake,allowedOrigin:"https://preview.example.invalid"}});
await wrongOrigin.click();
assert(wrongOrigin.button.disabled===true,"wrong-origin intake left inquiry button active");
assert(wrongOrigin.requests.length===0,"wrong-origin intake submitted to backend");

const empty=createHarness({valid:false});
await empty.click();
assert(empty.requests.length===0,"invalid form submitted");

const noConsent=createHarness({consent:false});
await noConsent.click();
assert(noConsent.requests.length===0,"unconsented form submitted");

const success=createHarness();
assert(success.fields.package.value==="Basic — $89 setup","Basic package deep-link preselection broken");
await success.click();
assert(success.requests.length===1,"valid submission did not send exactly once");
assert(success.requests[0].package_interest==="Basic — $89 setup","wrong package submitted");
assert(success.requests[0].contact_consent===true,"privacy consent omitted");
assert(success.status.textContent.includes("Inquiry received and saved securely"),"success confirmation missing");
assert(success.status.textContent.includes("No email app or second send is needed"),"unnecessary second email step");
assert(success.button.textContent==="Inquiry received","submit button not acknowledged");
assert(success.button.disabled===false,"submit button left locked");
assert(success.location.href==="submission-status.html","confirmed submission did not navigate to confirmation page");
assert(JSON.parse(success.stored["mx.confirmed-submission"]).kind==="inquiry","confirmed reference missing");
await success.click();
assert(success.requests.length===1,"duplicate submission on repeated click");
success.fields.description.value="A new request";
success.edit();
await success.click();
assert(success.requests.length===2,"edited inquiry not allowed");
assert(success.requests[0].request_id!==success.requests[1].request_id,"new inquiry reused idempotency key");

const retry=createHarness({failFirst:true});
await retry.click();
assert(retry.requests.length===1 && retry.button.textContent==="Submit project inquiry","error incorrectly marked complete");
assert(!retry.stored["mx.confirmed-submission"],"failed submission produced a confirmation");
await retry.click();
assert(retry.requests.length===2,"retry did not resubmit");
assert(retry.requests[0].request_id===retry.requests[1].request_id,"retry incorrectly changed idempotency key");
assert(retry.button.textContent==="Inquiry received","retry did not confirm success");
console.log("MX Continuity inquiry form: PASS (validation, privacy, package preselection, one-click confirmation, no email redirect, idempotency, retry)");

const addonSource=fs.readFileSync(new URL("../assets/add-ons.js",import.meta.url),"utf8");
const addonPage=fs.readFileSync(new URL("../contact.html",import.meta.url),"utf8");
const catalog=[...addonSource.matchAll(/"([a-z0-9-]+)": \[\s*"([^"]+)"\s*,/g)];
assert(catalog.length===19,"catalog count mismatch");
for(const [,id,title] of catalog){
 assert(addonPage.includes('value="'+id+'"'),"missing catalog selection "+id);
 assert(source.includes(JSON.stringify(title)),"price/title drift "+id);
}
const withAddons=createHarness({selected:["domain-connection","brand-starter-kit","monthly-add-on-check-in","unknown"]});
withAddons.fields.description.value="";
await withAddons.click();
assert(withAddons.requests.length===1,"add-on-only request failed");
const details=withAddons.requests[0].project_details;
assert(details.includes("Domain Connection — $39 setup")&&details.includes("Brand Starter Kit — $349")&&details.includes("Monthly Add-on Check-In — $15/month per website")&&!details.includes("unknown"),"selected add-on interests lost or unknown option accepted");
assert(withAddons.requests[0].package_interest==="Basic — $89 setup","package lost");
const all=createHarness({selected:catalog.map(x=>x[1])});
await all.click();
assert(all.requests.length===1&&catalog.every(x=>all.requests[0].project_details.includes(x[2])),"all selections not transported");
const long=createHarness({selected:catalog.map(x=>x[1])});
long.fields.description.value="x".repeat(3000);
await long.click();
assert(long.requests.length===0,"oversized combined details submitted");
console.log("MX add-on catalog, package linkage, selection-only, all options and length guard: PASS");

const tiers={basic:"Basic — $89 setup",business:"Business — $199 setup",continuity:"Continuity — $400 setup",custom:"Custom quote"};
let single=0,pair=0,additional=0;
async function exercise(packageKey,selected,description=""){
 const h=createHarness({packageKey,selected});
 h.fields.description.value=description;
 await h.click();
 assert(h.requests.length===1,"request count "+packageKey);
 const payload=h.requests[0];
 assert(payload.package_interest===tiers[packageKey],"package drift "+packageKey);
 const expected=catalog.filter(x=>selected.includes(x[1]));
 const details=expected.length?"Requested add-ons (inquiry only; final quote required):\n"+expected.map(x=>"• "+x[2]).join("\n")+(description?"\n\nAdditional project details:\n"+description:""):description;
 assert(payload.project_details===details,"incorrect add-ons "+packageKey+" "+selected.join(","));
 assert(payload.contact_consent===true,"consent missing");
 assert(h.location.href==="submission-status.html","no confirmation");
 await h.click();
 assert(h.requests.length===1,"duplicate");
}
for(const packageKey of Object.keys(tiers)){
 for(const [,id] of catalog){await exercise(packageKey,[id]);single++;}
 for(let i=0;i<catalog.length;i++)for(let j=i+1;j<catalog.length;j++){await exercise(packageKey,[catalog[i][1],catalog[j][1]]);pair++;}
 await exercise(packageKey,catalog.map(x=>x[1]));additional++;
 await exercise(packageKey,[],"Details only");additional++;
 await exercise(packageKey,[catalog[5][1],catalog[17][1],"unknown"],"Extra details");additional++;
 for(const opts of [{intake:{...validIntake,enabled:false}},{intake:{...validIntake,allowedOrigin:"https://preview.invalid"}},{consent:false},{token:false},{selected:[],description:""},{selected:["unknown"],description:""},{selected:catalog.map(x=>x[1]),description:"x".repeat(3000)}]){
  const h=createHarness({packageKey,selected:[catalog[0][1]],...opts});
  if(Object.hasOwn(opts,"description"))h.fields.description.value=opts.description;
  await h.click();assert(h.requests.length===0,"negative case submitted "+packageKey);additional++;
 }
 const h=createHarness({packageKey,selected:[catalog[0][1]],failFirst:true});await h.click();assert(!h.stored["mx.confirmed-submission"],"false confirmation");await h.click();assert(h.requests.length===2&&h.requests[0].request_id===h.requests[1].request_id,"retry failed");additional++;
}
for(const [,id,title] of catalog){const label=title.replaceAll("&","&amp;");assert(addonPage.includes('value="'+id+'" data-addon-title="'+label+'"'),"HTML catalog drift "+id);}
console.log("Expanded inquiry matrix: PASS "+single+" single, "+pair+" pair, "+additional+" additional, "+catalog.length+" catalog labels");

import {ADDONS,planDraft,inquiryDraftInput,verifyInvoiceDraft} from "../assets/quote-draft.mjs";
const approved={basic:[8900,2500],business:[19900,4900],continuity:[40000,8900],custom:[null,null]};
let quoteCases=0;
for(const [packageId,[setup,care]] of Object.entries(approved)){
 for(const a of ADDONS){
  const result=planDraft({packageId,addonIds:[a.id],careRequested:true,websiteCount:2});
  assert(result.paymentAuthorized===false&&result.quoteRequiresWrittenApproval,"draft authorized payment");
  assert(result.setupEstimateCents===(setup===null||a.kind==="custom"?null:setup+(a.kind==="recurring"?0:a.cents)),"setup amount mismatch");
  assert(result.monthlyEstimateCents===(care===null?null:care+(a.kind==="recurring"?3000:0)),"monthly amount mismatch");
  assert(result.review.includes("care_consent_required"),"missing care consent gate");
  if(a.kind==="recurring")assert(result.review.includes("check_in_consent_required"),"missing check-in consent gate");
  quoteCases++;
 }
 for(let i=0;i<ADDONS.length;i++)for(let j=i+1;j<ADDONS.length;j++){
  const a=ADDONS[i],b=ADDONS[j],r=planDraft({packageId,addonIds:[a.id,b.id]});
  const overlapping=a.covers.some(x=>b.covers.includes(x));
  assert(r.overlaps.length>0===overlapping,"overlap mismatch");
  if(overlapping)assert(r.setupEstimateCents===null&&r.review.includes("overlapping_deliverables"),"duplicate service priced");
  assert(!r.paymentAuthorized,"draft authorized payment");quoteCases++;
 }
 const all=planDraft({packageId,addonIds:ADDONS.map(x=>x.id)});
 assert(all.setupEstimateCents===null&&all.overlaps.length>0&&!all.paymentAuthorized,"all add-ons should need review");quoteCases++;
 const duplicate=planDraft({packageId,addonIds:["domain-connection","domain-connection"]});
 assert(duplicate.selected.length===1&&duplicate.setupEstimateCents===(setup===null?null:setup+3900),"repeat item was double counted");quoteCases++;
}
for(const options of [{packageId:"unknown"},{packageId:"basic",addonIds:["unknown"]},{packageId:"basic",websiteCount:0},{packageId:"basic",websiteCount:1.5}]){
 let rejected=false;try{planDraft(options)}catch{rejected=true}assert(rejected,"invalid draft accepted");quoteCases++;
}
assert(ADDONS.every(x=>catalog.some(([,id,title])=>id===x.id&&title===x.title)),"draft catalog drift");
console.log("Quote draft matrix: PASS "+quoteCases+" cases (no payment, overlaps blocked, recurring separated)");

let parserCases=0;
for(const [package_interest,packageId] of [["Basic — $89 setup","basic"],["Business — $199 setup","business"],["Continuity — $400 setup","continuity"],["Custom quote","custom"]]){
 for(const a of ADDONS){
  const r=inquiryDraftInput({package_interest,project_details:"Requested add-ons (inquiry only; final quote required):\n• "+a.title+"\n\nAdditional project details:\n• "+ADDONS[0].title});
  assert(r.packageId===packageId&&r.addonIds.length===1&&r.addonIds[0]===a.id,"inquiry draft parsing mismatch");parserCases++;
 }
}
assert(inquiryDraftInput({package_interest:"Basic — $89 setup",project_details:"Ordinary details\n• "+ADDONS[0].title}).addonIds.length===0,"free text promoted to selected add-on");parserCases++;
assert(inquiryDraftInput({package_interest:"unknown"}).packageId===null,"unknown package accepted");parserCases++;
assert(inquiryDraftInput({package_interest:"Basic — $89 setup",project_details:"Requested add-ons (inquiry only; final quote required):\n• Fake $1"}).unrecognizedCount===1,"unknown title accepted");parserCases++;
console.log("Owner inquiry draft parser: PASS "+parserCases+" cases");

const manifestOptions={packageId:"basic",addonIds:["domain-connection","monthly-add-on-check-in"],websiteCount:2,careRequested:true};
const fixtureLine=(code,name,quantity,unit_cents,pricing_kind)=>({code,name,quantity,unit_cents,line_total_cents:quantity*unit_cents,pricing_kind});
const manifest={status:"draft_only",currency:"usd",payment_authorized:false,third_party_fees_excluded:true,setup_estimate_cents:12800,promotion_pending:false,promotion_addon_id:"domain-connection",promotion_discount_cents:390,setup_after_promotion_cents:12410,monthly_estimate_cents:5500,setup_is_starting:false,blockers:["written_scope_approval_required","payment_disabled","care_consent_required","check_in_consent_required"],setup_lines:[fixtureLine("matrix-continuity-setup-89","Basic",1,8900,"fixed"),fixtureLine("mx-addon-domain-connection","Domain",1,3900,"fixed")],monthly_lines:[fixtureLine("matrix-continuity-basic-25","Care",1,2500,"recurring"),fixtureLine("mx-addon-monthly-add-on-check-in","Check-in",2,1500,"recurring")]};
assert(verifyInvoiceDraft(manifestOptions,manifest),"valid itemized manifest rejected");
for(const tampered of [{...manifest,payment_authorized:true},{...manifest,setup_estimate_cents:1},{...manifest,monthly_estimate_cents:1},{...manifest,blockers:[]},{...manifest,setup_lines:[...manifest.setup_lines,manifest.setup_lines[0]]},{...manifest,monthly_lines:[manifest.monthly_lines[0],{...manifest.monthly_lines[1],quantity:1}]},{...manifest,status:"open"},{...manifest,currency:"eur"}])assert(!verifyInvoiceDraft(manifestOptions,tampered),"unsafe manifest accepted");
console.log("Itemized invoice response verification: PASS (9 cases)");

let promotionCases=0;
for(const packageId of ["basic","business","continuity","custom"]){
 const sets=[[],...ADDONS.map(a=>[a.id]),...ADDONS.flatMap((a,i)=>ADDONS.slice(i+1).map(b=>[a.id,b.id])),ADDONS.map(a=>a.id),["domain-connection","domain-connection"]];
 for(const addonIds of sets){
  const draft=planDraft({packageId,addonIds,websiteCount:2,careRequested:true});
  const candidates=ADDONS.filter(a=>addonIds.includes(a.id)&&a.kind==="fixed").sort((a,b)=>b.cents-a.cents||(a.id<b.id?-1:a.id>b.id?1:0));
  const manual=packageId==="custom"||draft.overlaps.length>0||ADDONS.some(a=>addonIds.includes(a.id)&&["starting","custom"].includes(a.kind));
  const discount=manual?null:Math.floor((candidates[0]?.cents??0)/10);
  assert(draft.promotionPending===manual&&draft.promotionAddonId===(manual?null:candidates[0]?.id??null)&&draft.promotionDiscountCents===discount&&draft.setupAfterPromotionCents===(manual?null:draft.setupEstimateCents-discount),"promotion mismatch");
  promotionCases++;
 }
}
assert(!verifyInvoiceDraft(manifestOptions,{...manifest,promotion_discount_cents:391}),"tampered promotion accepted");
assert(!verifyInvoiceDraft(manifestOptions,{...manifest,setup_after_promotion_cents:1}),"tampered discounted total accepted");
console.log("Highest eligible add-on promotion: PASS "+promotionCases+" combinations and two manifest tamper tests");
