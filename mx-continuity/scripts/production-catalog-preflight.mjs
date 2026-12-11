// Read-only catalog readiness check. Does not create charges, activate prices, or make network calls.
export function inspectProductionCatalog({products,prices,webhooks,selected,expectedWebhook}) {
  const expected={basic_setup:[8900,null],business_setup:[19900,null],continuity_setup:[40000,null],basic_care:[2500,"month"],business_care:[4900,"month"],continuity_care:[8900,"month"]};
  const report={slots:{},blockers:[],ready:false,read_only:true};
  if(!Array.isArray(products)||!Array.isArray(prices)||!Array.isArray(webhooks)||!selected||typeof selected!=="object"){report.blockers.push("invalid_catalog_snapshot");return report;}
  if(new Set(Object.values(selected)).size!==6||Object.keys(selected).length!==6)report.blockers.push("six_distinct_explicit_price_selections_required");
  for(const [slot,[amount,interval]] of Object.entries(expected)){
    const id=selected[slot],p=prices.find(x=>x.id===id),prod=products.find(x=>x.id===p?.product),tier=slot.split("_")[0];
    const issues=[];
    if(!p||!prod){issues.push("missing_price_or_product");}
    else {
      if(p.livemode!==true||prod.livemode!==true)issues.push("not_live_mode");
      if(p.currency!=="usd"||p.unit_amount!==amount)issues.push("wrong_amount_or_currency");
      if(interval?(p.recurring?.interval!==interval||p.recurring?.interval_count!==1||p.recurring?.usage_type!=="licensed"):p.recurring!=null)issues.push("wrong_billing_interval");
      if(prod.metadata?.business!=="mx_continuity"&&prod.metadata?.service!=="mx_continuity")issues.push("wrong_business");
      if(prod.metadata?.tier!==tier)issues.push("wrong_tier");
      if(p.active!==true||prod.active!==true)issues.push("archived");
      if(prod.metadata?.retired_from_new_sales==="true")issues.push("retired_offer");
      if(p.metadata?.test_only==="true"||prod.metadata?.test_only==="true")issues.push("test_only");
    }
    report.slots[slot]={expected_cents:amount,interval,issues};
    if(issues.length)report.blockers.push(slot+":"+issues.join(","));
  }
  const required=["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.async_payment_failed","charge.refunded","charge.dispute.created","radar.early_fraud_warning.created","customer.subscription.created","customer.subscription.updated","customer.subscription.deleted","invoice.paid","invoice.payment_failed"];
  let validUrl=false;
  try{const u=new URL(expectedWebhook);validUrl=u.protocol==="https:"&&!u.username&&!u.password&&u.port===""&&u.search===""&&u.hash===""&&u.pathname.startsWith("/functions/v1/")&&u.pathname.endsWith("/mx-production-stripe-webhook");}catch{}
  const matching=validUrl?webhooks.filter(w=>w.url===expectedWebhook&&w.livemode===true&&w.status==="enabled"&&Array.isArray(w.enabled_events)&&required.every(e=>w.enabled_events.includes(e))):[];
  if(matching.length!==1)report.blockers.push("dedicated_live_webhook_not_verified");
  report.ready=report.blockers.length===0;
  return report;
}
