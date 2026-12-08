const APPROVED_ORIGIN = 'https://theurbanmatrixlab.com';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPROVED_SETUP_AMOUNTS = Object.freeze({ basic_setup:8900, business_setup:19900, continuity_setup:40000 });
export const BILLING_EVENTS = Object.freeze([
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed',
  'charge.refunded', 'charge.dispute.created', 'radar.early_fraud_warning.created'
]);

export function billingConfigured(config) {
  try {
    const origin = new URL(config.origin);
    return config.mode === 'test' && /^(rk|sk)_test_/.test(config.apiKey || '') &&
      origin.protocol === 'https:' && origin.origin === config.origin && config.origin === APPROVED_ORIGIN &&
      config.prices && Object.keys(APPROVED_SETUP_AMOUNTS).every(k => /^price_/.test(config.prices[k] || '')) && Boolean(config.webhookSecret?.startsWith('whsec_'));
  } catch { return false; }
}

// Hosted URLs are accepted only when they point to the exact test session.
function hostedSessionId(value) {
  try {
    const u = new URL(value);
    if (u.origin !== 'https://checkout.stripe.com' || u.username || u.password) return null;
    const match = u.pathname.match(/^\/(?:g|c)\/pay\/(cs_test_[A-Za-z0-9]+)$/);
    return match?.[1] || null;
  } catch { return null; }
}
function matchesSetupSession(session, orderId, amount, expectedId) {
  return session?.livemode === false && session.mode === 'payment' &&
    session.client_reference_id === orderId && session.currency === 'usd' &&
    session.amount_total === amount && /^cs_test_[A-Za-z0-9]+$/.test(session.id || '') &&
    (!expectedId || session.id === expectedId);
}
function usableSession(session) {
  return session.status === 'open' && session.payment_status === 'unpaid' &&
    Number.isSafeInteger(session.expires_at) && session.expires_at > Math.floor(Date.now()/1000) &&
    hostedSessionId(session.url) === session.id;
}

// Test-mode setup only. Recurring checkout stays closed until its service-start terms are agreed.
export function createCheckoutHandler({ config, stripe, admin, verifiedUser }) {
  return async req => {
    const trustedOrigin = req.headers.get('origin') === config.origin;
    const headers = { 'Cache-Control':'no-store', 'Vary':'Origin', ...(trustedOrigin ? {
      'Access-Control-Allow-Origin':config.origin, 'Access-Control-Allow-Headers':'authorization, apikey, content-type',
      'Access-Control-Allow-Methods':'POST, OPTIONS'
    } : {}) };
    const reply = (data,status=200) => Response.json(data,{ status,headers });
    if (req.method === 'OPTIONS') return trustedOrigin ? new Response(null,{ status:204,headers }) : reply({ error:'origin_not_allowed' },403);
    if (req.method !== 'POST') return reply({ error:'method_not_allowed' },405);
    if (!billingConfigured(config)) return reply({ error:'test_billing_not_configured' },503);
    if (!trustedOrigin) return reply({ error:'origin_not_allowed' },403);
    let user;
    try { user = await verifiedUser(); } catch { return reply({ error:'authentication_required' },401); }
    if (!UUID.test(user?.id || '')) return reply({ error:'authentication_required' },401);
    let body;
    try {
      const raw = await req.text();
      if (new TextEncoder().encode(raw).length > 2000) return reply({ error:'invalid_request' },413);
      body = JSON.parse(raw);
    } catch { return reply({ error:'invalid_request' },400); }
    if (!UUID.test(body?.invoice_id || '') || !Object.hasOwn(APPROVED_SETUP_AMOUNTS,body?.tier) ||
        Object.keys(body).some(k=>!['invoice_id','tier'].includes(k)))
      return reply({ error:'invalid_request' },400);
    if (config.qaScope && (user.id !== config.qaScope.userId || body.invoice_id !== config.qaScope.invoiceId || body.tier !== config.qaScope.tier))
      return reply({ error:'qa_checkout_not_authorized' },403);
    const selectedPrice = config.prices[body.tier];
    const expectedAmount = APPROVED_SETUP_AMOUNTS[body.tier];
    let price;
    try { price = await stripe.prices.retrieve(selectedPrice); }
    catch { return reply({ error:'processor_unavailable' },503); }
    if (price.livemode !== false || price.active !== true || price.unit_amount !== expectedAmount || price.currency !== 'usd' || price.recurring) return reply({ error:'price_not_approved' },503);
    const { data:reserved,error } = await admin.rpc('veil_reserve_setup_checkout',{
      p_invoice_id:body.invoice_id,p_user_id:user.id,p_price_id:selectedPrice,p_origin:config.origin
    });
    let order=reserved;
    if (error || !UUID.test(order?.id || '')) return reply({ error:'invoice_not_payable' },409);
    if (order.session_url) {
      const sessionId = hostedSessionId(order.session_url);
      if (!sessionId) return reply({ error:'checkout_requires_review' },409);
      let saved;
      try { saved = await stripe.checkout.sessions.retrieve(sessionId); }
      catch { return reply({ error:'processor_unavailable' },503); }
      if (!matchesSetupSession(saved,order.id,expectedAmount,sessionId))
        return reply({ error:'checkout_confirmation_pending' },503);
      if (saved.status === 'expired') {
        if (config.expiredRecovery !== true || saved.payment_status !== 'unpaid' || saved.payment_intent !== null ||
            !Number.isSafeInteger(saved.expires_at) || saved.expires_at > Math.floor(Date.now()/1000))
          return reply({ error:'checkout_expired_requires_review' },409);
        const { data:recovered,error:recoveryError } = await admin.rpc('veil_recover_expired_setup_checkout',{
          p_id:order.id,p_user_id:user.id,p_session:saved
        });
        if (recoveryError || recovered?.id !== order.id || recovered.session_url !== null ||
            !UUID.test(recovered.parameters?.metadata?.mx_attempt || ''))
          return reply({ error:'checkout_expired_requires_review' },409);
        order=recovered;
      } else {
        if (!usableSession(saved)) return reply({ error:'checkout_requires_review' },409);
        return reply({ url:saved.url,test_mode:true });
      }
    }
    try {
      const attempt=order.parameters?.metadata?.mx_attempt;
      if (attempt !== undefined && !UUID.test(attempt)) return reply({ error:'checkout_confirmation_pending' },503);
      const key=attempt ? `matrix-setup-v2/${order.id}/${attempt}` : `matrix-setup-v1/${order.id}`;
      const session = await stripe.checkout.sessions.create(order.parameters,{ idempotencyKey:key });
      if (!matchesSetupSession(session,order.id,expectedAmount) || !usableSession(session) ||
          (attempt && session.metadata?.mx_attempt !== attempt))
        return reply({ error:'checkout_confirmation_pending' },503);
      const { data:bound,error:bindError } = await admin.rpc('veil_bind_setup_checkout',{ p_id:order.id,p_session:session });
      if (bindError || bound?.ok !== true || hostedSessionId(bound.url) !== session.id) return reply({ error:'checkout_confirmation_pending' },503);
      return reply({ url:bound.url,test_mode:true });
    } catch { return reply({ error:'checkout_confirmation_pending' },503); }
  };
}

// Store only reconciliation fields; never persist customer addresses or payment-method data here.
export function eventReceipt(event) {
  const o = event?.data?.object || {};
  const idOf = value => typeof value === 'string' ? value : value?.id || null;
  return {
    id:event.id,type:event.type,livemode:event.livemode,api_version:event.api_version || null,
    object:{ id:o.id,mode:o.mode || null,client_reference_id:o.client_reference_id || null,
      payment_status:o.payment_status || null,currency:o.currency || null,
      amount_total:o.amount_total ?? null,amount:o.amount ?? null,amount_refunded:o.amount_refunded ?? null,
      payment_intent:idOf(o.payment_intent),charge:idOf(o.charge),invoice:idOf(o.invoice) }
  };
}


export const QA_SUBSCRIPTION_EVENTS=Object.freeze(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed']);
export function qaSubscriptionReceipt(event){
 const o=event?.data?.object||{},invoice=event.type.startsWith('invoice.'),parent=o.parent?.subscription_details;
 const m=invoice?(parent?.metadata||o.subscription_details?.metadata||{}):(o.metadata||{});
 const idOf=v=>typeof v==='string'?v:v?.id||null;
 return {id:event.id,type:event.type,livemode:event.livemode,created:event.created,object_id:o.id,
 subscription_id:invoice?idOf(parent?.subscription||o.subscription):o.id,customer_id:idOf(o.customer),
 status:o.status||null,currency:invoice?o.currency||null:null,
 amount_due:invoice?o.amount_due??null:null,amount_paid:invoice?o.amount_paid??null:null,
 billing_reason:invoice?o.billing_reason||null:null,qa_reference:m.qa_reference||null,test_only:m.test_only||null,business:m.business||null};
}

export function qaCombinedReceipt(event){
 const o=event?.data?.object||{},m=o.metadata||{},idOf=v=>typeof v==='string'?v:v?.id||null;
 return {id:event.id,type:event.type,livemode:event.livemode,test_only:m.test_only||null,business:m.business||null,order_id:m.mx_qa_combined_order||null,
 object_id:o.id||null,client_reference_id:o.client_reference_id||null,currency:o.currency||null,mode:o.mode||null,
 amount_total:o.amount_total??null,amount:o.amount??null,amount_refunded:o.amount_refunded??null,payment_status:o.payment_status||null,payment_intent:idOf(o.payment_intent)};
}
export function createWebhookHandler({ config, verifyEvent, admin }) {
  return async req => {
    const reply=(data,status=200)=>Response.json(data,{ status,headers:{ 'Cache-Control':'no-store' } });
    if (req.method !== 'POST') return reply({ error:'method_not_allowed' },405);
    if (config.mode !== 'test' || !config.webhookSecret?.startsWith('whsec_')) return reply({ error:'test_webhook_not_configured' },503);
    const signature=req.headers.get('stripe-signature');
    if (!signature) return reply({ error:'invalid_signature' },400);
    let event;
    try {
      const raw=await req.text();
      if (new TextEncoder().encode(raw).length>1000000) return reply({ error:'invalid_request' },413);
      // The Stripe SDK verifies the original raw text and enforces timestamp tolerance.
      event=await verifyEvent(raw,signature,config.webhookSecret);
    } catch { return reply({ error:'invalid_signature' },400); }
    if (event.livemode !== false) return reply({ error:'wrong_mode' },400);
    if (QA_SUBSCRIPTION_EVENTS.includes(event.type)) {
      const receipt=qaSubscriptionReceipt(event);
      if(receipt.test_only!=='true'||receipt.business!=='mx_continuity'||!/^MXC-[0-9]{8}-RECURRING-[A-Z0-9-]{1,40}$/.test(receipt.qa_reference||''))return reply({received:true,ignored:true});
      const {data,error}=await admin.rpc('mx_record_qa_subscription_event',{p_event:receipt});
      if(error||data?.ok!==true)return reply({error:'event_not_recorded'},503);
      return reply({received:true,ignored:data.ignored===true,replayed:data.replayed===true});
    }
    if (['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','charge.refunded'].includes(event.type)&&event.data?.object?.metadata?.mx_qa_combined_order){
      const receipt=qaCombinedReceipt(event);
      if(receipt.test_only!=='true'||receipt.business!=='mx_continuity'||!UUID.test(receipt.order_id||''))return reply({received:true,ignored:true});
      const {data,error}=await admin.rpc('mx_record_qa_combined_event',{p_event:receipt});
      if(error||data?.ok!==true)return reply({error:'event_not_recorded'},503);
      return reply({received:true,ignored:data.ignored===true,replayed:data.replayed===true});
    }
    if (!BILLING_EVENTS.includes(event.type)) return reply({ received:true,ignored:true });
    const { data,error }=await admin.rpc('veil_record_setup_event',{ p_event:eventReceipt(event) });
    if (error || data?.ok !== true) return reply({ error:'event_not_recorded' },503);
    return reply({ received:true,replayed:data.replayed===true });
  };
}

