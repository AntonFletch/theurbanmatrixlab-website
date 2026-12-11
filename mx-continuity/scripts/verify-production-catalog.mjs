import assert from 'node:assert/strict';
import {inspectProductionCatalog} from './production-catalog-preflight.mjs';
const amounts=[8900,19900,40000,2500,4900,8900],slots=['basic_setup','business_setup','continuity_setup','basic_care','business_care','continuity_care'];
const selected=Object.fromEntries(slots.map((s,i)=>[s,'price_fixture_'+i]));
const products=slots.map((s,i)=>({id:'prod_fixture_'+i,livemode:true,active:true,metadata:{business:'mx_continuity',tier:s.split('_')[0]}}));
const prices=slots.map((s,i)=>({id:selected[s],product:products[i].id,livemode:true,active:true,currency:'usd',unit_amount:amounts[i],recurring:i<3?null:{interval:'month',interval_count:1,usage_type:'licensed'}}));
const expectedWebhook='https://project.example.invalid/functions/v1/mx-production-stripe-webhook';
const webhooks=[{livemode:true,status:'enabled',url:expectedWebhook,enabled_events:['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','charge.refunded','charge.dispute.created','radar.early_fraud_warning.created','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed']}];
const fixture={products,prices,selected,webhooks,expectedWebhook};
assert.equal(inspectProductionCatalog(fixture).ready,true);
for(const edit of [x=>x.prices[0].active=false,x=>x.products[0].active=false,x=>x.products[0].metadata.retired_from_new_sales='true',x=>x.prices[0].livemode=false,x=>x.products[0].livemode=false,x=>x.prices[0].unit_amount=29900,x=>x.prices[3].recurring.interval='year',x=>x.prices[3].recurring.interval_count=2,x=>x.products[0].metadata.business='other',x=>x.products[0].metadata.tier='business',x=>x.webhooks=[],x=>x.webhooks[0].enabled_events.pop(),x=>x.webhooks[0].livemode=false,x=>x.webhooks[0].url='https://project.example.invalid/functions/v1/veil-stripe-webhook',x=>x.selected.basic_setup=x.selected.basic_care,x=>delete x.selected.basic_setup]){const x=structuredClone(fixture);edit(x);assert.equal(inspectProductionCatalog(x).ready,false);}
console.log('Production catalog preflight: PASS (17 offline scenarios; no live calls)');
