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
console.log("MX Continuity checkout function: PASS (three approved sandbox package prices, test-only gate, idempotent setup session, verified reuse, expired/paid session rejection, processor mismatch rejection, wrong-price rejection)");
