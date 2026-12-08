import {createClient} from "https://esm.sh/@supabase/supabase-js@2.118.0";
const base="https://xdaxbueyftyljsrhabpx.supabase.co",key="sb_publishable_eZ5ydFnC0SESdeT9Up_-0A_Mez9ljvZ",db=createClient(base,key);
const qaId="911c5136-591f-4493-b6c5-9a1d37d25a13",status=document.getElementById("status"),form=document.getElementById("qa-login"),password=document.getElementById("qa-password"),signin=document.getElementById("signin"),orders=document.getElementById("orders"),refresh=document.getElementById("refresh");
const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(v/100):"Unavailable";
const el=(tag,t)=>{const x=document.createElement(tag);if(t!==undefined)x.textContent=t;return x;};
const button=t=>{const x=el("button",t);x.className="button button-gold";x.type="button";return x;};
function render(o){
 const article=el("section");article.className="qa-order";article.append(el("h2",o.scope_reference));
 const setup=el("ul");for(const l of o.manifest.setup_lines)setup.append(el("li",l.name+" — "+money(l.line_total_cents)));
 article.append(el("h3","One-time setup"),setup,el("p","Eligible 10% discount: "+money(o.manifest.promotion_discount_cents)),el("p","Total sandbox payment: "+money(o.setup_due_cents)),el("p","Montana test tax: $0.00. Third-party expenses excluded."));
 const monthly=el("ul");for(const l of o.manifest.monthly_lines)monthly.append(el("li",l.name+" — "+money(l.line_total_cents)+" / month (optional; separately authorized)"));
 if(monthly.children.length)article.append(el("h3","Optional monthly services — not charged here"),monthly,el("p","First 30 days of package care are included after documented go-live. A separate authorization is required for monthly billing."));
 if(!o.accepted){
  const label=el("label"),check=el("input");check.type="checkbox";label.append(check,document.createTextNode(" I accept this synthetic test order, its displayed amount and scope. This does not authorize real services or monthly charges."));
  const accept=button("Accept test order");accept.disabled=true;check.addEventListener("change",()=>accept.disabled=!check.checked);
  accept.addEventListener("click",async()=>{if(!check.checked)return;accept.disabled=true;status.textContent="Recording synthetic acceptance…";
   try{const {data,error}=await db.rpc("mx_qa_accept_my_order",{p_order_id:o.order_id,p_expected_total:o.setup_due_cents,p_terms_version:o.terms_version,p_affirmative:true});
    if(error||data?.test_only!==true||data?.order_id!==o.order_id)throw Error("acceptance not confirmed");await load();
   }catch{status.textContent="Test acceptance not confirmed. Refresh and retry.";accept.disabled=false;}});
  article.append(label,accept);
 }else{
  article.append(el("p","Database invoice status: "+(o.invoice_status||"unavailable")));
  if(["draft","open"].includes(o.invoice_status)){
   const pay=button("Open "+money(o.setup_due_cents)+" sandbox checkout");pay.addEventListener("click",async()=>{pay.disabled=true;status.textContent="Opening Stripe test checkout…";
    try{const {data:{session}}=await db.auth.getSession();if(!session?.access_token||session.user?.id!==qaId)throw Error("test sign-in required");
     const response=await fetch(base+"/functions/v1/mx-qa-combined-checkout",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify({order_id:o.order_id})});
     const r=await response.json();if(!response.ok||r.test_mode!==true||r.amount_cents!==o.setup_due_cents)throw Error("checkout unavailable");
     const target=new URL(r.url);if(target.origin!=="https://checkout.stripe.com"||target.username||target.password||!/^\/(?:g|c)\/pay\/cs_test_[A-Za-z0-9]+$/.test(target.pathname))throw Error("invalid test link");
     location.href=target.href;
    }catch{status.textContent="Sandbox checkout could not be confirmed. Refresh before retrying.";pay.disabled=false;}});
   article.append(pay);
  }else article.append(el("p","No new payment will be started for this invoice. Status comes from the database, not the return URL."));
 }
 return article;
}
async function load(){
 orders.replaceChildren();form.hidden=true;refresh.hidden=true;
 try{
  const {data:{user},error}=await db.auth.getUser();
  if(error||user?.id!==qaId){status.textContent="Dedicated QA sign-in required.";form.hidden=false;return;}
  const r=await db.rpc("mx_qa_my_orders");
  if(r.error||!Array.isArray(r.data))throw Error("orders unavailable");
  const valid=r.data.filter(o=>o.manifest?.status==="draft_only"&&o.manifest?.payment_authorized===false&&o.manifest?.promotion_pending===false&&o.setup_due_cents===o.manifest.setup_after_promotion_cents);
  if(valid.length!==r.data.length)throw Error("test order verification failed");
  status.textContent=valid.length?"Verified synthetic test orders. Payment status is refreshed from the database.":"No assigned test orders.";
  for(const o of valid)orders.append(render(o));refresh.hidden=false;
 }catch{status.textContent="Could not confirm test orders. Retry sign-in or refresh.";form.hidden=false;}
}
form.addEventListener("submit",async e=>{e.preventDefault();signin.disabled=true;
 try{const r=await db.auth.signInWithPassword({email:"qa-client-02@example.com",password:password.value});if(r.error||r.data?.user?.id!==qaId)throw Error("test sign-in failed");await load();}
 catch{status.textContent="Test sign-in failed.";}finally{password.value="";signin.disabled=false;}});
refresh.addEventListener("click",load);await load();
