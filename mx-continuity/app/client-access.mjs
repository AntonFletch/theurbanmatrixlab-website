import {createClient} from "https://esm.sh/@supabase/supabase-js@2.118.0";
const db=createClient("https://xdaxbueyftyljsrhabpx.supabase.co","sb_publishable_eZ5ydFnC0SESdeT9Up_-0A_Mez9ljvZ");
const $=id=>document.getElementById(id);
const form=$("client-signin"),account=$("account"),select=$("client-select"),status=$("access-status");
let allowed=new Set(),revision=0;
function say(s){status.textContent=s}
function clear(){allowed=new Set();select.replaceChildren();for(const id of ["checks","inquiries","tickets","invoices"])$(id).replaceChildren();account.hidden=true;}
function list(id,rows,format,empty){const root=$(id);root.replaceChildren();for(const text of rows.length?rows.map(format):[empty]){const item=document.createElement("li");item.textContent=text;root.append(item);}}
function date(v){return v?new Date(v).toLocaleDateString("en-US",{timeZone:"America/Denver"}):"Date not recorded"}
function money(v,c){return Number.isInteger(v)&&c==="usd"?new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(v/100):"Amount unavailable"}
async function records(){
 const generation=++revision,client=select.value;
 if(!allowed.has(client)){clear();say("No authorized business selected.");return;}
 say("Checking your business records…");
 for(const id of ["checks","inquiries","tickets","invoices"])$(id).replaceChildren();
 const queries=[
 ["checks","mx_ops_inspections","scheduled_date,status,manual_review_status","scheduled_date",r=>date(r.scheduled_date)+" · "+r.status+" · Manual review: "+(r.manual_review_status||"not recorded"),"No checkups recorded."],
 ["inquiries","mx_client_inquiries","subject,status,created_at","created_at",r=>r.subject+" · "+r.status+" · "+date(r.created_at),"No customer website inquiries recorded."],
 ["tickets","veil_support_tickets","ticket_code,subject,status,created_at","created_at",r=>(r.ticket_code||"Ticket")+" · "+r.subject+" · "+r.status,"No support tickets recorded."],
 ["invoices","veil_invoices","invoice_no,amount_cents,currency,status","created_at",r=>r.invoice_no+" · "+money(r.amount_cents,r.currency)+" · "+r.status,"No invoices recorded."]
 ];
 const results=await Promise.all(queries.map(async ([id,table,fields,order,format,empty])=>{try{const {data,error}=await db.from(table).select(fields).eq("client_id",client).order(order,{ascending:false}).limit(50);return{id,data,error,format,empty}}catch{return{id,error:true}}}));
 if(generation!==revision||!allowed.has(client))return;
 let failed=false;for(const r of results){if(r.error){failed=true;list(r.id,[],()=>"", "Records could not be verified. Refresh to retry.");}else list(r.id,r.data||[],r.format,r.empty);}
 say(failed?"Some records could not be verified.":"Secure client records · read-only access.");
}
async function open(){
 const generation=++revision;clear();form.hidden=true;
 const {data:{user},error}=await db.auth.getUser();if(generation!==revision)return;
 if(error||!user){form.hidden=false;say("Sign in with your authorized client account.");return;}
 const {data:staff,error:staffError}=await db.from("veil_memberships").select("role,active").eq("user_id",user.id).maybeSingle();
 if(generation!==revision)return;
 if(staffError){form.hidden=false;say("Account permissions could not be verified. Try again.");return;}
 if(staff?.active===true&&staff.role==="origin"){location.replace("/master.html");return;}
 const {data:membership,error:me}=await db.from("veil_client_users").select("client_id").eq("user_id",user.id).eq("active",true);
 if(generation!==revision)return;
 if(me||!membership?.length){form.hidden=false;say("This account has no verified client access. Sign in with an authorized client account.");return;}
 const ids=[...new Set(membership.map(r=>r.client_id))];
 const {data:clients,error:ce}=await db.from("veil_clients").select("id,business_name").in("id",ids).order("business_name");
 if(generation!==revision)return;
 if(ce||!clients?.length){form.hidden=false;say("Client access could not be verified.");return;}
 for(const c of clients){if(!ids.includes(c.id))continue;allowed.add(c.id);const o=document.createElement("option");o.value=c.id;o.textContent=c.business_name;select.append(o);}
 if(!allowed.size){form.hidden=false;say("No verified business is assigned.");return;}
 account.hidden=false;await records();
}
form.addEventListener("submit",async e=>{e.preventDefault();$("signin").disabled=true;say("Signing in…");try{const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error){say("Sign-in failed. Check your credentials.");return;}await open();}catch{say("Sign-in could not be verified.");}finally{$("password").value="";$("signin").disabled=false;}});
$("signout").addEventListener("click",async()=>{++revision;clear();await db.auth.signOut();form.hidden=false;say("Signed out. Sign in to continue.");});
$("refresh").addEventListener("click",()=>open().catch(()=>{clear();form.hidden=false;say("Unable to verify account.");}));
select.addEventListener("change",()=>records().catch(()=>say("Records unavailable.")));
db.auth.onAuthStateChange(event=>{if(event==="SIGNED_OUT"){++revision;clear();form.hidden=false;say("Signed out. Sign in to continue.");}});
open().catch(()=>{clear();form.hidden=false;say("Unable to verify secure session.");});
