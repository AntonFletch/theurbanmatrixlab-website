// QA only: Stripe is authoritative; the browser submits an order ID, never prices.
const ORIGIN='https://theurbanmatrixlab.com';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRICE=/^price_[A-Za-z0-9]+$/;
function hostedId(value){try{const u=new URL(value);return u.origin==='https://checkout.stripe.com'&&!u.username&&!u.password?u.pathname.match(/^\/(?:g|c)\/pay\/(cs_test_[A-Za-z0-9]+)$/)?.[1]||null:null;}catch{return null;}}
function validSession(s,order,expectedId=null){
 return s?.livemode===false&&s.mode==='payment'&&s.currency==='usd'&&s.client_reference_id===order.order_id&&
  s.metadata?.mx_qa_combined_order===order.order_id&&s.metadata?.test_only==='true'&&s.metadata?.business==='mx_continuity'&&
  s.amount_total===order.amount_cents&&s.total_details?.amount_discount===order.discount_cents&&s.total_details?.amount_tax===0&&
  /^cs_test_[A-Za-z0-9]+$/.test(s.id||'')&&(!expectedId||s.id===expectedId)&&s.status==='open'&&s.payment_status==='unpaid'&&
  Number.isSafeInteger(s.expires_at)&&s.expires_at>Math.floor(Date.now()/1000)&&hostedId(s.url)===s.id;
}
function validOrder(o,id){
 if(o?.order_id!==id||o.currency!=='usd'||!Number.isSafeInteger(o.amount_cents)||o.amount_cents<=0||
   !Number.isSafeInteger(o.discount_cents)||o.discount_cents<0||!Array.isArray(o.lines)||!o.lines.length||o.lines.length>19||
   (o.session_id!==null&&!/^cs_test_[A-Za-z0-9]+$/.test(o.session_id||'')))return false;
 if(o.lines.some(l=>!PRICE.test(l?.price_id||'')||typeof l.code!=='string'||l.quantity!==1||!Number.isSafeInteger(l.unit_cents)||l.unit_cents<=0||typeof l.promotion!=='boolean'))return false;
 const eligible=o.lines.filter(l=>l.code.startsWith('mx-addon-')).sort((a,b)=>b.unit_cents-a.unit_cents||(a.code<b.code?-1:a.code>b.code?1:0));
 const promo=o.lines.filter(l=>l.promotion);
 return new Set(o.lines.map(l=>l.price_id)).size===o.lines.length&&new Set(o.lines.map(l=>l.code)).size===o.lines.length&&
   promo.length===(eligible.length?1:0)&&(!promo.length||promo[0].code===eligible[0].code)&&
   o.discount_cents===(promo.length?Math.floor(promo[0].unit_cents/10):0)&&
   o.amount_cents===o.lines.reduce((s,l)=>s+l.unit_cents,0)-o.discount_cents;
}
export function createCombinedQAHandler({config,stripe,admin,verifiedUser}){
 return async req=>{
  const trusted=req.headers.get('origin')===ORIGIN,headers={'Cache-Control':'no-store','Vary':'Origin',...(trusted?{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})};
  const reply=(data,status=200)=>Response.json(data,{status,headers});
  if(req.method==='OPTIONS')return trusted?new Response(null,{status:204,headers}):reply({error:'origin_not_allowed'},403);
  if(req.method!=='POST')return reply({error:'method_not_allowed'},405);
  if(config.mode!=='test'||!/^(rk|sk)_test_/.test(config.apiKey||'')||!config.webhookSecret?.startsWith('whsec_'))return reply({error:'test_billing_not_configured'},503);
  if(!trusted)return reply({error:'origin_not_allowed'},403);
  let user;try{user=await verifiedUser();}catch{return reply({error:'authentication_required'},401);}
  if(!UUID.test(user?.id||''))return reply({error:'authentication_required'},401);
  let body;try{const raw=await req.text();if(new TextEncoder().encode(raw).length>300)return reply({error:'invalid_request'},413);body=JSON.parse(raw);}catch{return reply({error:'invalid_request'},400);}
  if(!body||Object.keys(body).length!==1||!UUID.test(body.order_id||''))return reply({error:'invalid_request'},400);
  const {data:order,error}=await admin.rpc('mx_reserve_qa_combined_checkout',{p_order_id:body.order_id,p_user_id:user.id});
  if(error||!validOrder(order,body.order_id))return reply({error:'qa_order_not_payable'},409);
  try{
   if(order.session_id){
    const saved=await stripe.checkout.sessions.retrieve(order.session_id);
    if(!validSession(saved,order,order.session_id))return reply({error:'checkout_requires_review'},409);
    return reply({url:saved.url,test_mode:true,amount_cents:order.amount_cents});
   }
   const prices=await Promise.all(order.lines.map(l=>stripe.prices.retrieve(l.price_id)));
   if(prices.some((p,i)=>p.id!==order.lines[i].price_id||p.livemode!==false||p.active!==true||p.currency!=='usd'||p.unit_amount!==order.lines[i].unit_cents||p.recurring||typeof p.product!=='string'||!p.product))return reply({error:'price_not_approved'},503);
   if(new Set(prices.map(p=>p.product)).size!==prices.length)return reply({error:'price_not_approved'},503);
   const promoIndex=order.lines.findIndex(l=>l.promotion);
   let discount;
   if(promoIndex>=0){
    const cid='mxcqa-'+order.order_id,product=prices[promoIndex].product;
    let coupon;
    try{coupon=await stripe.coupons.create({id:cid,percent_off:10,duration:'once',max_redemptions:1,applies_to:{products:[product]},name:'MX Continuity QA 10%',metadata:{test_only:'true',mx_qa_combined_order:order.order_id}},{idempotencyKey:'mxqa-combined-coupon/'+order.order_id});}
    catch{coupon=await stripe.coupons.retrieve(cid,{expand:['applies_to']});}
    // Product restrictions are not always present in an unexpanded create response.
    if(!coupon.applies_to?.products)coupon=await stripe.coupons.retrieve(cid,{expand:['applies_to']});
    if(coupon.id!==cid||coupon.livemode!==false||coupon.percent_off!==10||coupon.duration!=='once'||coupon.max_redemptions!==1||coupon.valid!==true||coupon.applies_to?.products?.length!==1||coupon.applies_to.products[0]!==product||coupon.metadata?.mx_qa_combined_order!==order.order_id)return reply({error:'promotion_not_approved'},503);
    discount={discounts:[{coupon:cid}]};
   }
   const metadata={business:'mx_continuity',test_only:'true',mx_qa_combined_order:order.order_id};
   const params={mode:'payment',allowed_payment_method_types:['card'],line_items:order.lines.map(l=>({price:l.price_id,quantity:1})),...discount,automatic_tax:{enabled:false},
    client_reference_id:order.order_id,metadata,payment_intent_data:{metadata},
    success_url:ORIGIN+'/mx-continuity/qa-combined.html?returned=1',cancel_url:ORIGIN+'/mx-continuity/qa-combined.html?cancelled=1'};
   const session=await stripe.checkout.sessions.create(params,{idempotencyKey:'mxqa-combined-session/'+order.order_id});
   if(!validSession(session,order))return reply({error:'checkout_confirmation_pending'},503);
   const sanitized={id:session.id,livemode:session.livemode,mode:session.mode,status:session.status,payment_status:session.payment_status,currency:session.currency,client_reference_id:session.client_reference_id,amount_total:session.amount_total};
   const {data:bound,error:bindError}=await admin.rpc('mx_bind_qa_combined_checkout',{p_order_id:order.order_id,p_session:sanitized});
   if(bindError||bound?.ok!==true||bound.session_id!==session.id)return reply({error:'checkout_confirmation_pending'},503);
   return reply({url:session.url,test_mode:true,amount_cents:order.amount_cents});
  }catch{return reply({error:'checkout_confirmation_pending'},503);}
 };
}
