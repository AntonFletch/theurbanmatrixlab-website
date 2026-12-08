import assert from "node:assert/strict";
import {billingConfigured,createCheckoutHandler} from "../server-functions/veil-create-checkout/_shared/billing.mjs";
const origin="https://theurbanmatrixlab.com";
const tiers=[
  {tier:"basic_setup",price:"price_mock_basic",amount:8900},
  {tier:"business_setup",price:"price_mock_business",amount:19900},
  {tier:"continuity_setup",price:"price_mock_continuity",amount:40000}
];
const prices=Object.fromEntries(tiers.map(t=>[t.tier,t.price]));
const config={mode:"test",origin,apiKey:"sk_test_mock",webhookSecret:"whsec_mock",prices};
assert.equal(billingConfigured(config),true);
assert.equal(billingConfigured({...config,mode:"disabled"}),false);
assert.equal(billingConfigured({...config,prices:{...prices,continuity_setup:""}}),false);
const calls=[];
const orderId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const sessionId="cs_test_mock123";
const hosted="https://checkout.stripe.com/g/pay/"+sessionId+"#completeFragment";
let amount=8900, savedUrl=null, savedOverride={}, retrieveFails=false, createOverride={};
const session=(extra={})=>({id:sessionId,url:hosted,livemode:false,mode:"payment",client_reference_id:orderId,currency:"usd",amount_total:amount,status:"open",payment_status:"unpaid",expires_at:Math.floor(Date.now()/1000)+3600,...extra});
const stripe={prices:{retrieve:async id=>{const tier=tiers.find(t=>t.price===id);amount=tier?.amount;calls.push(["price",id]);return{id,livemode:false,active:true,unit_amount:amount,currency:"usd",recurring:null};}},checkout:{sessions:{
 create:async(params,opts)=>{calls.push(["checkout",params,opts.idempotencyKey]);return session(createOverride);},
 retrieve:async id=>{calls.push(["retrieve",id]);if(retrieveFails)throw Error("unavailable");return session(savedOverride);}
}}};
const admin={rpc:async(name,args)=>{calls.push(["rpc",name,args]);return name==="veil_reserve_setup_checkout"?{data:{id:orderId,parameters:{mode:"payment"},session_url:savedUrl}}:{data:{ok:true,url:hosted}};}};
const handler=createCheckoutHandler({config,stripe,admin,verifiedUser:async()=>({id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"})});
const request=tier=>new Request(origin+"/functions/v1/veil-create-checkout",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({invoice_id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",tier})});
for(const tier of tiers){
 const response=await handler(request(tier.tier));
 assert.equal(response.status,200,tier.tier+" approved test price should pass");
 const result=await response.json();assert.equal(result.test_mode,true);assert.equal(result.url,hosted);
 assert.ok(calls.some(x=>x[0]==="price"&&x[1]===tier.price));
}
assert.equal(calls.filter(x=>x[0]==="checkout").length,3);
assert.ok(calls.filter(x=>x[0]==="checkout").every(x=>x[2]==="matrix-setup-v1/"+orderId));
savedUrl=hosted;
const reused=await handler(request("business_setup"));
assert.equal(reused.status,200);assert.equal((await reused.json()).url,hosted);
assert.ok(calls.some(x=>x[0]==="retrieve"&&x[1]===sessionId));
for(const [override,status,reason] of [
 [{status:"expired",url:null},409,"checkout_expired_requires_review"],
 [{status:"complete",payment_status:"paid",url:null},409,"checkout_requires_review"],
 [{expires_at:1},409,"checkout_requires_review"],
 [{livemode:true},503,"checkout_confirmation_pending"],
 [{amount_total:1},503,"checkout_confirmation_pending"],
 [{client_reference_id:"other"},503,"checkout_confirmation_pending"],
 [{url:"https://malicious.example/g/pay/"+sessionId},409,"checkout_requires_review"]
]){
 savedOverride=override;
 const r=await handler(request("business_setup"));assert.equal(r.status,status);assert.equal((await r.json()).error,reason);
}
savedOverride={};retrieveFails=true;
let r=await handler(request("business_setup"));assert.equal(r.status,503);assert.equal((await r.json()).error,"processor_unavailable");
retrieveFails=false;savedUrl="https://malicious.example/g/pay/"+sessionId;
r=await handler(request("business_setup"));assert.equal(r.status,409);
assert.equal(calls.filter(x=>x[0]==="checkout").length,3,"reusing or rejecting a saved session must not create duplicate payments");
savedUrl=null;createOverride={livemode:true};
r=await handler(request("business_setup"));assert.equal(r.status,503);assert.equal((await r.json()).error,"checkout_confirmation_pending");
createOverride={};
const badStripe={...stripe,prices:{retrieve:async()=>({livemode:false,active:true,unit_amount:8900,currency:"usd",recurring:null})}};
const badHandler=createCheckoutHandler({config,stripe:badStripe,admin,verifiedUser:async()=>({id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"})});
const bad=await badHandler(new Request(origin+"/functions/v1/veil-create-checkout",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({invoice_id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",tier:"business_setup"})}));
assert.equal(bad.status,503,"checkout must refuse a price that does not match its approved package");
assert.equal(billingConfigured({...config,origin:"https://matrix-continuity-demo.example.invalid"}),false,"checkout must reject unapproved origins");
// Recovery is off unless explicitly enabled. Test exact old/new generation with a synthetic processor and DB.
const token="dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const replacementId="cs_test_replacement123";
const replacementUrl="https://checkout.stripe.com/g/pay/"+replacementId+"#newFragment";
const expired=session({amount_total:19900,status:"expired",url:null,payment_intent:null,expires_at:1});
let recoveryCalls=0,createCalls=0,bindCalls=0,recoverFail=false,expiredOverride={},badGeneration=false;
const recoveryStripe={...stripe,checkout:{sessions:{
 retrieve:async()=>({...expired,...expiredOverride}),
 create:async(params,opts)=>{
   createCalls++;
   assert.equal(opts.idempotencyKey,"matrix-setup-v2/"+orderId+"/"+token);
   assert.equal(params.metadata.mx_attempt,token);
   return session({id:replacementId,url:replacementUrl,amount_total:19900,metadata:{mx_attempt:badGeneration?"wrong":token}});
 }
}}};
const recoveryAdmin={rpc:async(name,args)=>{
 if(name==="veil_reserve_setup_checkout")return{data:{id:orderId,parameters:{mode:"payment"},session_url:hosted}};
 if(name==="veil_recover_expired_setup_checkout"){recoveryCalls++;assert.equal(args.p_id,orderId);assert.equal(args.p_session.id,sessionId);return recoverFail?{error:"conflict"}:{data:{id:orderId,session_url:null,parameters:{mode:"payment",metadata:{mx_attempt:token}}}}}
 if(name==="veil_bind_setup_checkout"){bindCalls++;return{data:{ok:true,url:replacementUrl}}}
 throw Error("unexpected RPC");
}};
const recoverHandler=createCheckoutHandler({config:{...config,expiredRecovery:true},stripe:recoveryStripe,admin:recoveryAdmin,verifiedUser:async()=>({id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"})});
const offHandler=createCheckoutHandler({config,stripe:recoveryStripe,admin:recoveryAdmin,verifiedUser:async()=>({id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"})});
assert.equal((await offHandler(request("business_setup"))).status,409);assert.equal(recoveryCalls,0);
let recoveredResponse=await recoverHandler(request("business_setup"));assert.equal(recoveredResponse.status,200);assert.equal((await recoveredResponse.json()).url,replacementUrl);
assert.deepEqual([recoveryCalls,createCalls,bindCalls],[1,1,1]);
for(const override of [{payment_intent:"pi_pending"},{payment_status:"paid"},{livemode:true},{expires_at:Math.floor(Date.now()/1000)+1000}]){
 expiredOverride=override;assert.notEqual((await recoverHandler(request("business_setup"))).status,200);
}
assert.deepEqual([recoveryCalls,createCalls,bindCalls],[1,1,1]);
expiredOverride={};recoverFail=true;assert.equal((await recoverHandler(request("business_setup"))).status,409);assert.equal(createCalls,1);
recoverFail=false;badGeneration=true;assert.equal((await recoverHandler(request("business_setup"))).status,503);assert.equal(bindCalls,1);
console.log("MX Continuity checkout function: PASS (three approved sandbox package prices, test-only gate, idempotent setup session, verified reuse, expired/paid session rejection, processor mismatch rejection, wrong-price rejection)");

const scope={userId:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",invoiceId:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",tier:"basic_setup"};
const scopedHandler=createCheckoutHandler({config:{...config,qaScope:scope},stripe,admin,verifiedUser:async()=>({id:scope.userId})});
const beforeScope=calls.length;
assert.equal((await scopedHandler(request("business_setup"))).status,403);
assert.equal((await scopedHandler(new Request(origin+"/functions/v1/veil-create-checkout",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({invoice_id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",tier:"basic_setup"})}))).status,403);
const wrongUserHandler=createCheckoutHandler({config:{...config,qaScope:scope},stripe,admin,verifiedUser:async()=>({id:"dddddddd-dddd-4ddd-8ddd-dddddddddddd"})});
assert.equal((await wrongUserHandler(request("basic_setup"))).status,403);
assert.equal(calls.length,beforeScope,"denied QA scopes must never reach Stripe or the database");
assert.equal((await scopedHandler(request("basic_setup"))).status,200);
console.log("Exact sandbox client/invoice scope: PASS");

const addonIDs=["website-graphics-trio","brand-starter-kit","motion-logo","short-promo-video","three-social-clips","domain-connection","business-email-setup","booking-integration","secure-intake-form","payment-integration","analytics-setup","business-launch-setup","brand-visual-kit","brand-in-motion","promo-content-kit","lead-capture-booking","lead-to-payment-setup","monthly-add-on-check-in","custom-add-on"];
let deniedCount=0;
for(const tier of ["basic_setup","business_setup","continuity_setup","custom"]){
 for(const id of addonIDs){
  const r=await handler(new Request(origin+"/functions/v1/veil-create-checkout",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify({invoice_id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",tier,addons:[id]})}));
  assert.equal(r.status,400);deniedCount++;
 }
}
for(const tier of ["basic_care","business_care","continuity_care"]){assert.equal((await handler(request(tier))).status,400);deniedCount++;}
console.log("Unsupported billing selections fail closed: PASS "+deniedCount+" cases");
