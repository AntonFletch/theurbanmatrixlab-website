import assert from 'node:assert/strict';
import { BILLING_EVENTS, createWebhookHandler, eventReceipt, QA_SUBSCRIPTION_EVENTS, qaSubscriptionReceipt } from '../server-functions/veil-create-checkout/_shared/billing.mjs';

const origin='https://theurbanmatrixlab.com';
const eventBase=(type,id='evt_test_001')=>({
  id, type, livemode:false, api_version:'2026-09-30.endive',
  data:{ object:{id:'cs_test_mock',mode:'payment',payment_status:'paid',currency:'usd',
    amount_total:19900,amount:19900,payment_intent:'pi_test_mock',
    customer_email:'not-to-be-persisted@example.invalid',customer_details:{name:'NOT FOR STORAGE'}}}
});
const records=new Map();
const calls=[];
const admin={rpc:async(name,args)=>{
  assert.equal(name,'veil_record_setup_event');
  assert.ok(!JSON.stringify(args).includes('NOT FOR STORAGE'));
  assert.ok(!JSON.stringify(args).includes('customer_email'));
  const ev=args.p_event;
  calls.push(ev);
  const replayed=records.has(ev.id);
  records.set(ev.id,ev);
  return {data:{ok:true,replayed},error:null};
}};
const verifyEvent=async(raw,signature,secret)=>{
  assert.equal(secret,'whsec_mock_test');
  if(signature!=='sig_mock_valid')throw new Error('invalid_signature');
  return JSON.parse(raw);
};
const config={mode:'test',webhookSecret:'whsec_mock_test'};
const req=(event,signature='sig_mock_valid')=>new Request(origin+'/stripe-webhook',{
  method:'POST',headers:{'content-type':'application/json',
  ...(signature?{'stripe-signature':signature}:{})},
  body:JSON.stringify(event)
});
const handle=createWebhookHandler({config,verifyEvent,admin});

assert.deepEqual([...BILLING_EVENTS],[
  'checkout.session.completed','checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed','charge.refunded',
  'charge.dispute.created','radar.early_fraud_warning.created'
]);

const noSig=await handle(req(eventBase('checkout.session.completed'),null));
assert.equal(noSig.status,400,'missing signature must fail');

const badSig=await handle(req(eventBase('checkout.session.completed'),'sig_bad'));
assert.equal(badSig.status,400,'invalid signature must fail');

const wrongMode=await handle(req({...eventBase('checkout.session.completed'),livemode:true}));
assert.equal(wrongMode.status,400,'livemode webhooks must not reach sandbox records');

const ignored=await handle(req(eventBase('customer.created','evt_unapproved')));
assert.equal(ignored.status,200);
assert.equal((await ignored.json()).ignored,true);
assert.equal(calls.length,0,'unexpected events must not be recorded');

for(let i=0;i<BILLING_EVENTS.length;i++){
  const event=eventBase(BILLING_EVENTS[i],`evt_mock_${i}`);
  const res=await handle(req(event));
  assert.equal(res.status,200,`event ${event.type} failed`);
  assert.equal((await res.json()).replayed,false);
}
assert.equal(calls.length,6);

const duplicate=await handle(req(eventBase(BILLING_EVENTS[0],'evt_mock_0')));
assert.equal(duplicate.status,200);
assert.equal((await duplicate.json()).replayed,true,'idempotent duplicate must be marked replayed');

const notConfigured=createWebhookHandler({config:{mode:'disabled',webhookSecret:''},verifyEvent,admin});
assert.equal((await notConfigured(req(eventBase(BILLING_EVENTS[0])))).status,503,'disabled mode must fail closed');

const failure=createWebhookHandler({config,verifyEvent,admin:{rpc:async()=>({error:{message:'mock_down'},data:null})}});
assert.equal((await failure(req(eventBase(BILLING_EVENTS[0],'evt_unavailable')))).status,503,'failed database write must return retryable error');

const receipt=eventReceipt(eventBase('charge.refunded','evt_redact'));
assert.equal(receipt.object.amount_total,19900);
assert.equal(receipt.object.customer_email,undefined);
assert.equal(receipt.object.customer_details,undefined);

console.log('MX Continuity sandbox webhook: PASS (six event types, signature gating, mode isolation, replay, 503 retry, data minimization)');

const qaCalls=[],qaHandler=createWebhookHandler({config,verifyEvent,admin:{rpc:async(name,args)=>{assert.equal(name,'mx_record_qa_subscription_event');qaCalls.push(args.p_event);return {data:{ok:true,replayed:false},error:null};}}});
const qaMeta={test_only:'true',business:'mx_continuity',qa_reference:'MXC-20261208-RECURRING-FIXTURE'};
const qaEvent=(type)=>({id:'evt_qa_fixture',type,livemode:false,created:1796760000,data:{object:type.startsWith('invoice.')?{id:'in_fixture',customer:'cus_fixture',status:type==='invoice.paid'?'paid':'open',currency:'usd',amount_due:5500,amount_paid:type==='invoice.paid'?5500:0,billing_reason:'subscription_cycle',parent:{subscription_details:{subscription:'sub_fixture',metadata:qaMeta}},customer_email:'NOT FOR STORAGE'}:{id:'sub_fixture',customer:'cus_fixture',status:'active',metadata:qaMeta,customer_email:'NOT FOR STORAGE'}}});
for(const type of QA_SUBSCRIPTION_EVENTS){const e=qaEvent(type),res=await qaHandler(req(e));assert.equal(res.status,200);assert.equal(qaCalls.at(-1).subscription_id,'sub_fixture');assert.ok(!JSON.stringify(qaCalls.at(-1)).includes('NOT FOR STORAGE'));}
const unrelated=qaEvent('customer.subscription.created');unrelated.data.object.metadata={};
assert.equal((await (await qaHandler(req(unrelated))).json()).ignored,true);
assert.equal(qaCalls.length,5);
assert.equal((await qaHandler(req({...qaEvent('invoice.paid'),livemode:true}))).status,400);
assert.equal((await qaHandler(req(qaEvent('invoice.paid'),'bad'))).status,400);
console.log('Signed QA subscription event routing: PASS (5 event types, non-QA exclusion, redaction, signature and mode gating)');

const combinedCalls=[],combinedHandler=createWebhookHandler({config,verifyEvent,admin:{rpc:async(name,args)=>{assert.equal(name,'mx_record_qa_combined_event');combinedCalls.push(args.p_event);return {data:{ok:true},error:null};}}});
const combined=eventBase('checkout.session.completed','evt_combined_fixture');
combined.data.object.metadata={business:'mx_continuity',test_only:'true',mx_qa_combined_order:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'};
assert.equal((await combinedHandler(req(combined))).status,200);
assert.equal(combinedCalls.length,1);assert.equal(combinedCalls[0].order_id,combined.data.object.metadata.mx_qa_combined_order);
assert.ok(!JSON.stringify(combinedCalls[0]).includes('NOT FOR STORAGE'));
assert.equal((await combinedHandler(req({...combined,livemode:true}))).status,400);
assert.equal((await combinedHandler(req(combined,'bad'))).status,400);
console.log('Combined QA signed event routing: PASS');
