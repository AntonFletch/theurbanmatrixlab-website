// Test-only subscription checkout. The server derives every line from written QA consent.
const ORIGIN='https://theurbanmatrixlab.com',UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATES=Object.freeze({'matrix-continuity-basic-25':2500,'matrix-continuity-business-49':4900,'matrix-continuity-care-89':8900,'mx-addon-monthly-add-on-check-in':1500});
const ADDON='mx-addon-monthly-add-on-check-in',TRIAL_END=1799337600;
function hostedId(url){try{const u=new URL(url);return u.origin==='https://checkout.stripe.com'&&!u.username&&!u.password?u.pathname.match(/^\/(?:g|c)\/pay\/(cs_test_[A-Za-z0-9]+)$/)?.[1]||null:null;}catch{return null;}}
function validSpec(s,id,now){
 if(s?.order_id!==id||s.test_only!==true||s.currency!=='usd'||s.qa_reference!=='MXC-20261209-RECURRING-'+id.replace(/-/g,'').toUpperCase()||s.trial_end!==TRIAL_END||s.trial_end<now+172800||!Array.isArray(s.items)||s.items.length!==2||!Number.isSafeInteger(s.monthly_cents))return false;
 if((s.customer_id!==null&&!/^cus_[A-Za-z0-9]+$/.test(s.customer_id||''))||(s.session_id!==null&&!/^cs_test_[A-Za-z0-9]+$/.test(s.session_id||''))||(s.session_id&&!s.customer_id))return false;
 return new Set(s.items.map(l=>l.code)).size===2&&new Set(s.items.map(l=>l.price_id)).size===2&&s.items.filter(l=>l.code===ADDON).length===1&&s.items.every(l=>Object.hasOwn(RATES,l.code)&&/^price_[A-Za-z0-9]+$/.test(l.price_id||'')&&l.unit_cents===RATES[l.code]&&l.quantity===(l.code===ADDON?2:1)&&l.line_cents===l.quantity*l.unit_cents)&&s.monthly_cents===s.items.reduce((n,l)=>n+l.line_cents,0);
}
function metadataFor(s){return {business:'mx_continuity',test_only:'true',qa_reference:s.qa_reference,qa_order:s.order_id};}
function matchingMeta(m,s){const expected=metadataFor(s);return Object.keys(expected).every(k=>m?.[k]===expected[k]);}
function validCustomer(c,s){return c?.livemode===false&&!c.deleted&&/^cus_[A-Za-z0-9]+$/.test(c.id||'')&&(!s.customer_id||s.customer_id===c.id)&&matchingMeta(c.metadata,s);}
function validSession(x,s,now){
 const lines=x?.line_items?.data;
 return x?.livemode===false&&x.mode==='subscription'&&x.currency==='usd'&&x.status==='open'&&['unpaid','no_payment_required'].includes(x.payment_status)&&x.amount_total===0&&x.client_reference_id===s.order_id&&x.customer===s.customer_id&&matchingMeta(x.metadata,s)&&x.automatic_tax?.enabled===true&&x.expires_at>now&&hostedId(x.url)===x.id&&(!s.session_id||s.session_id===x.id)&&Array.isArray(lines)&&x.line_items.has_more===false&&lines.length===s.items.length&&s.items.every(l=>lines.some(i=>i.price?.id===l.price_id&&i.quantity===l.quantity));
}
export function createRecurringQAHandler({config,stripe,admin,verifiedUser,nowSeconds=()=>Math.floor(Date.now()/1000)}){
 return async req=>{
 const trusted=req.headers.get('origin')===ORIGIN,headers={'Cache-Control':'no-store','Vary':'Origin',...(trusted?{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})},reply=(data,status=200)=>Response.json(data,{status,headers});
 if(req.method==='OPTIONS')return trusted?new Response(null,{status:204,headers}):reply({error:'origin_not_allowed'},403);
 if(req.method!=='POST')return reply({error:'method_not_allowed'},405);
 if(config.mode!=='test'||!/^(rk|sk)_test_/.test(config.apiKey||'')||!config.webhookSecret?.startsWith('whsec_'))return reply({error:'test_billing_not_configured'},503);
 if(!trusted)return reply({error:'origin_not_allowed'},403);
 let user;try{user=await verifiedUser();}catch{return reply({error:'authentication_required'},401);}
 if(!UUID.test(user?.id||''))return reply({error:'authentication_required'},401);
 let body;try{const raw=await req.text();if(new TextEncoder().encode(raw).length>300)return reply({error:'invalid_request'},413);body=JSON.parse(raw);}catch{return reply({error:'invalid_request'},400);}
 if(!body||Object.keys(body).length!==1||!UUID.test(body.order_id||''))return reply({error:'invalid_request'},400);
 let stage='reserve';
 try{
 const {data:s,error}=await admin.rpc('mx_reserve_qa_recurring_checkout',{p_order_id:body.order_id,p_user_id:user.id});
 if(error||!validSpec(s,body.order_id,nowSeconds()))return reply({error:'paid_qa_order_and_separate_consent_required'},409);
 stage='price_read';
 const prices=await Promise.all(s.items.map(l=>stripe.prices.retrieve(l.price_id)));
 if(prices.some((p,i)=>p.id!==s.items[i].price_id||p.livemode!==false||!p.active||p.currency!=='usd'||p.unit_amount!==s.items[i].unit_cents||p.recurring?.interval!=='month'||p.recurring?.interval_count!==1||p.recurring?.usage_type!=='licensed'))return reply({error:'price_not_approved'},503);
 stage=s.customer_id?'customer_read':'customer_create';
 let customer=s.customer_id?await stripe.customers.retrieve(s.customer_id):await stripe.customers.create({name:'SANDBOX ONLY — MX Continuity recurring QA',address:{city:'Missoula',state:'MT',postal_code:'59801',country:'US'},metadata:metadataFor(s)},{idempotencyKey:'mxc-qa-recurring-customer/'+s.order_id});
 if(!validCustomer(customer,s))return reply({error:'qa_customer_mismatch'},503);
 stage='customer_bind';
 const bound=await admin.rpc('mx_bind_qa_recurring_customer',{p_order_id:s.order_id,p_customer:{id:customer.id,livemode:customer.livemode,qa_reference:customer.metadata.qa_reference,test_only:customer.metadata.test_only}});
 if(bound.error||bound.data?.ok!==true||bound.data.customer_id!==customer.id)return reply({error:'qa_customer_confirmation_pending'},503);
 s.customer_id=customer.id;
 const meta=metadataFor(s);
 stage=s.session_id?'session_read':'session_create';
 const session=s.session_id?await stripe.checkout.sessions.retrieve(s.session_id,{expand:['line_items']}):await stripe.checkout.sessions.create({mode:'subscription',customer:s.customer_id,allowed_payment_method_types:['card'],payment_method_collection:'always',billing_address_collection:'required',customer_update:{address:'auto'},automatic_tax:{enabled:true},line_items:s.items.map(l=>({price:l.price_id,quantity:l.quantity})),subscription_data:{trial_end:s.trial_end,trial_settings:{end_behavior:{missing_payment_method:'cancel'}},metadata:meta},client_reference_id:s.order_id,metadata:meta,success_url:ORIGIN+'/mx-continuity/qa-combined.html?monthly_returned=1',cancel_url:ORIGIN+'/mx-continuity/qa-combined.html?monthly_cancelled=1',expand:['line_items']},{idempotencyKey:'mxc-qa-recurring-session/'+s.order_id});
 if(!validSession(session,s,nowSeconds()))return reply({error:'recurring_checkout_requires_review'},409);
 stage='session_bind';
 const b=await admin.rpc('mx_bind_qa_recurring_session',{p_order_id:s.order_id,p_session:{id:session.id,customer:session.customer,livemode:session.livemode,mode:session.mode,currency:session.currency,client_reference_id:session.client_reference_id,qa_reference:session.metadata.qa_reference,status:session.status,amount_total:session.amount_total}});
 if(b.error||b.data?.ok!==true||b.data.session_id!==session.id)return reply({error:'recurring_checkout_confirmation_pending'},503);
 return reply({url:session.url,test_mode:true,monthly_cents:s.monthly_cents,due_now_cents:0,first_charge_date:'2027-01-07'});
 }catch(e){const code=/^[a-zA-Z0-9_]{1,80}$/.test(e?.code||'')?e.code:'unknown';console.warn('mxc-recurring-qa',stage,Number.isInteger(e?.statusCode)?e.statusCode:0,code);return reply({error:'recurring_checkout_confirmation_pending'},503);}
 };
}
