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

function createHarness({ valid=true, consent=true, failFirst=false, intake=validIntake, selected=[] }={}) {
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
  const location = { search:"?package=basic",origin:"https://theurbanmatrixlab.com",href:"https://theurbanmatrixlab.com/mx-continuity/contact.html" };
  const mock = {
    window:{MX_INTAKE_CONFIG:intake,turnstile:{render:()=>"qa-widget",getResponse:()=>"qa-turnstile-token",reset:()=>{}}},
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
