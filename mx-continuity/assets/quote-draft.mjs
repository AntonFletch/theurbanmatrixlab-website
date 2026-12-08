// Draft estimate only. No checkout, payment, invoice creation or authorization.
const catalog = [
  {
    "id": "website-graphics-trio",
    "title": "Website Graphics Trio — $99",
    "kind": "fixed",
    "cents": 9900,
    "covers": [
      "website-graphics-trio"
    ]
  },
  {
    "id": "brand-starter-kit",
    "title": "Brand Starter Kit — $349",
    "kind": "fixed",
    "cents": 34900,
    "covers": [
      "brand-starter-kit"
    ]
  },
  {
    "id": "motion-logo",
    "title": "Motion Logo — $109",
    "kind": "fixed",
    "cents": 10900,
    "covers": [
      "motion-logo"
    ]
  },
  {
    "id": "short-promo-video",
    "title": "Short Promo Video — $149",
    "kind": "fixed",
    "cents": 14900,
    "covers": [
      "short-promo-video"
    ]
  },
  {
    "id": "three-social-clips",
    "title": "Three Social Clips — $299",
    "kind": "fixed",
    "cents": 29900,
    "covers": [
      "three-social-clips"
    ]
  },
  {
    "id": "domain-connection",
    "title": "Domain Connection — $39 setup",
    "kind": "fixed",
    "cents": 3900,
    "covers": [
      "domain-connection"
    ]
  },
  {
    "id": "business-email-setup",
    "title": "Business Email Setup — $59 setup",
    "kind": "fixed",
    "cents": 5900,
    "covers": [
      "business-email-setup"
    ]
  },
  {
    "id": "booking-integration",
    "title": "Booking Integration — $99",
    "kind": "fixed",
    "cents": 9900,
    "covers": [
      "booking-integration"
    ]
  },
  {
    "id": "secure-intake-form",
    "title": "Secure Intake Form — From $99",
    "kind": "starting",
    "cents": 9900,
    "covers": [
      "secure-intake-form"
    ]
  },
  {
    "id": "payment-integration",
    "title": "Payment Integration — From $149",
    "kind": "starting",
    "cents": 14900,
    "covers": [
      "payment-integration"
    ]
  },
  {
    "id": "analytics-setup",
    "title": "Analytics Setup — $99",
    "kind": "fixed",
    "cents": 9900,
    "covers": [
      "analytics-setup"
    ]
  },
  {
    "id": "business-launch-setup",
    "title": "Business Launch Setup — $179",
    "kind": "fixed",
    "cents": 17900,
    "covers": [
      "domain-connection",
      "business-email-setup",
      "analytics-setup"
    ]
  },
  {
    "id": "brand-visual-kit",
    "title": "Brand & Visual Kit — $429",
    "kind": "fixed",
    "cents": 42900,
    "covers": [
      "brand-starter-kit",
      "website-graphics-trio"
    ]
  },
  {
    "id": "brand-in-motion",
    "title": "Brand in Motion — $519",
    "kind": "fixed",
    "cents": 51900,
    "covers": [
      "brand-starter-kit",
      "website-graphics-trio",
      "motion-logo"
    ]
  },
  {
    "id": "promo-content-kit",
    "title": "Promo Content Kit — $429",
    "kind": "fixed",
    "cents": 42900,
    "covers": [
      "short-promo-video",
      "three-social-clips"
    ]
  },
  {
    "id": "lead-capture-booking",
    "title": "Lead Capture & Booking — $179",
    "kind": "starting",
    "cents": 17900,
    "covers": [
      "secure-intake-form",
      "booking-integration"
    ]
  },
  {
    "id": "lead-to-payment-setup",
    "title": "Lead-to-Payment Setup — $329",
    "kind": "starting",
    "cents": 32900,
    "covers": [
      "secure-intake-form",
      "booking-integration",
      "payment-integration"
    ]
  },
  {
    "id": "monthly-add-on-check-in",
    "title": "Monthly Add-on Check-In — $15/month per website",
    "kind": "recurring",
    "cents": 1500,
    "covers": [
      "monthly-add-on-check-in"
    ]
  },
  {
    "id": "custom-add-on",
    "title": "Custom Add-On — Quoted",
    "kind": "custom",
    "cents": null,
    "covers": [
      "custom-add-on"
    ]
  }
];
export const ADDONS = Object.freeze(catalog.map(x=>Object.freeze({...x,covers:Object.freeze(x.covers)})));
const byId = new Map(ADDONS.map(x=>[x.id,x]));
const packages = Object.freeze({basic:[8900,2500],business:[19900,4900],continuity:[40000,8900],custom:[null,null]});
export function planDraft({packageId,addonIds=[],websiteCount=1,careRequested=false,careAuthorized=false,checkInAuthorized=false}={}){
  if(!Object.hasOwn(packages,packageId)||!Array.isArray(addonIds)||addonIds.length>19||!Number.isSafeInteger(websiteCount)||websiteCount<1||websiteCount>100||[careRequested,careAuthorized,checkInAuthorized].some(x=>typeof x!=="boolean"))throw new Error("invalid_draft");
  const unique = [...new Set(addonIds)];
  if(unique.some(id=>!byId.has(id)))throw new Error("unknown_addon");
  const selected=ADDONS.filter(x=>unique.includes(x.id));
  const seen=new Map(), overlaps=[], review=[];
  for(const item of selected)for(const service of item.covers){if(seen.has(service))overlaps.push({service,items:[seen.get(service),item.id]});else seen.set(service,item.id);}
  const [setup,care]=packages[packageId];
  if(setup===null)review.push("custom_package_quote");
  if(overlaps.length)review.push("overlapping_deliverables");
  if(selected.some(x=>x.kind==="starting"||x.kind==="custom"))review.push("scope_and_price_confirmation");
  if(careRequested&&!careAuthorized)review.push("care_consent_required");
  const checkIn=selected.some(x=>x.kind==="recurring");
  if(checkIn&&!checkInAuthorized)review.push("check_in_consent_required");
  const priced=selected.filter(x=>x.kind==="fixed"||x.kind==="starting");
  const setupEstimateCents=setup===null||overlaps.length||selected.some(x=>x.kind==="custom")?null:setup+priced.reduce((sum,x)=>sum+x.cents,0);
  const monthlyEstimateCents=careRequested&&care===null?null:(careRequested?care:0)+(checkIn?1500*websiteCount:0);
  const setupIsStarting=selected.some(x=>x.kind==="starting");
  const promotionPending=setupEstimateCents===null||setupIsStarting;
  const eligible=selected.filter(x=>x.kind==="fixed").sort((a,b)=>b.cents-a.cents||(a.id<b.id?-1:a.id>b.id?1:0));
  const promotionAddonId=promotionPending?null:eligible[0]?.id??null;
  const promotionDiscountCents=promotionPending?null:Math.floor((eligible[0]?.cents??0)/10);
  const setupAfterPromotionCents=promotionPending?null:setupEstimateCents-promotionDiscountCents;
  return {packageId,selected:unique,overlaps,review,setupEstimateCents,monthlyEstimateCents,setupIsStarting,promotionPending,promotionAddonId,promotionDiscountCents,setupAfterPromotionCents,paymentAuthorized:false,quoteRequiresWrittenApproval:true,thirdPartyFeesExcluded:true};
}

const packageLabels=Object.freeze({"Basic — $89 setup":"basic","Business — $199 setup":"business","Continuity — $400 setup":"continuity","Custom quote":"custom"});
// Only the generated header block is parsed. Free text is never a price, invoice or consent.
export function inquiryDraftInput(record={}){
 const packageId=Object.hasOwn(packageLabels,record.package_interest)?packageLabels[record.package_interest]:null;
 const lines=String(record.project_details||"").replace(/\r\n/g,"\n").split("\n");
 const selected=new Set(), unrecognized=[];
 if(lines[0]==="Requested add-ons (inquiry only; final quote required):"){
  for(const line of lines.slice(1)){
   if(!line.trim())break;
   if(!line.startsWith("• ")){unrecognized.push(line);continue;}
   const item=ADDONS.find(a=>a.title===line.slice(2));
   if(item)selected.add(item.id);else unrecognized.push(line);
  }
 }
 return {packageId,addonIds:[...selected],unrecognizedCount:unrecognized.length};
}

const packageCodes=Object.freeze({basic:["matrix-continuity-setup-89","matrix-continuity-basic-25"],business:["matrix-continuity-setup-199","matrix-continuity-business-49"],continuity:["matrix-continuity-setup-400","matrix-continuity-care-89"]});
// Compare the read-only server manifest with the independent approved browser catalog.
export function verifyInvoiceDraft(options,server){
 const local=planDraft(options);
 if(!server||server.status!=="draft_only"||server.currency!=="usd"||server.payment_authorized!==false||server.third_party_fees_excluded!==true||
    server.setup_estimate_cents!==local.setupEstimateCents||server.monthly_estimate_cents!==local.monthlyEstimateCents||server.setup_is_starting!==local.setupIsStarting||server.promotion_pending!==local.promotionPending||server.promotion_addon_id!==local.promotionAddonId||server.promotion_discount_cents!==local.promotionDiscountCents||server.setup_after_promotion_cents!==local.setupAfterPromotionCents||
    !Array.isArray(server.blockers)||!["written_scope_approval_required","payment_disabled",...local.review].every(x=>server.blockers.includes(x)))return false;
 const setup=[],monthly=[];
 const make=(code,quantity,unit_cents,pricing_kind)=>({code,quantity,unit_cents,pricing_kind,line_total_cents:unit_cents===null?null:unit_cents*quantity});
 const codes=packageCodes[options.packageId], prices=packages[options.packageId];
 if(codes){setup.push(make(codes[0],1,prices[0],"fixed"));if(options.careRequested)monthly.push(make(codes[1],1,prices[1],"recurring"));}
 for(const item of ADDONS.filter(x=>local.selected.includes(x.id))){
   const isRecurring=item.kind==="recurring";
   (isRecurring?monthly:setup).push(make("mx-addon-"+item.id,isRecurring?(options.websiteCount??1):1,item.cents,item.kind));
 }
 function same(actual,expected){
   return Array.isArray(actual)&&actual.length===expected.length&&expected.every(x=>actual.filter(y=>y&&Object.keys(x).every(k=>y[k]===x[k])&&typeof y.name==="string"&&y.name.length>0).length===1);
 }
 return same(server.setup_lines,setup)&&same(server.monthly_lines,monthly);
}
