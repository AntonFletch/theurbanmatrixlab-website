import fs from "node:fs";
import vm from "node:vm";
import { createHash } from "node:crypto";

const check = (ok, message) => { if (!ok) throw new Error("UMX owner QA FAIL: " + message); };
const lock=JSON.parse(fs.readFileSync(".github/locks/umx-owner-approved.json","utf8"));
const required=["master.html","master.css","master.js","login.html","assets/umx-header-logo.png","favicon.svg"];
check(lock.owner_entry==="/master.html"&&lock.canonical_domain==="https://theurbanmatrixlab.com","approved owner destination changed");
check(required.every(path=>Object.hasOwn(lock.files,path)),"approved lock missing required file");
for(const [path,expected] of Object.entries(lock.files)){
  const bytes=fs.readFileSync(path);
  const actual=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  check(actual===expected,"approved owner design changed without lock update: "+path);
}
for(const page of ["index.html","about.html"]){
  const source=fs.readFileSync(page,"utf8");
  const links=[...source.matchAll(/href="([^"]+)">Owner (?:Login|Access)<\/a>/g)];
  check(links.length===2&&links.every(m=>m[1]==="/login.html?reauth=1&amp;next=%2Fmaster.html"),"desktop and mobile owner links must require reauthentication and owner-only destination: "+page);
}
const login = fs.readFileSync("login.html", "utf8");
check(!/return['"](?:owner|employee|customer)\.html['"]/.test(login),"retired login destination restored");
const dashboard = fs.readFileSync("master.js", "utf8");
const master = fs.readFileSync("master.html", "utf8");
const moduleMatch = login.match(/<script type="module">([\s\S]*?)<\/script>/i);
check(!!moduleMatch, "inline owner login module missing");
const loginSource = moduleMatch[1].replace(/^\s*import\s+\{\s*createClient\s*\}\s+from\s+['"][^'"]+['"];\s*/m, "");
check(!/^\s*import\b/m.test(loginSource), "unexpected import in login module");
new vm.Script("(async()=>{\n" + loginSource + "\n})()", {filename:"login.html"});
new vm.Script(dashboard, {filename:"master.js"});
check(login.includes("return ownerReturnPath()"), "owner redirect no longer preserves requested destination");
check(login.includes("target.origin!==location.origin"), "owner redirect missing same-origin guard");
check(login.includes("!['/master.html','/master'].includes(target.pathname)")&&login.includes("target.origin!==location.origin"), "owner redirect missing same-origin path guard");
check(login.includes("return '/master.html'+target.search+target.hash;"),"clean owner path must normalize to owner-verified destination");
check(dashboard.includes("next=\"+encodeURIComponent(next)"), "master access gate does not preserve record link");
check(master.includes("id=\"gate-login\""), "master access gate missing");
check(dashboard.includes("mx_project_inquiries")&&dashboard.includes("supportTicketRecord"),"record views missing");
check(master.includes("id=\"recovery-list\""),"recovery history missing");
check(!/sb_secret_|service_role|sk_live_/i.test(dashboard+login),"server credentials in public scripts");
check(dashboard.includes('critical?"bad":"warn","/master.html?ticket="'),"owner support alerts must open exact owner ticket, not client workspace");
check(dashboard.includes('x=>"/master.html?ticket="'),"owner activity must open exact support ticket");
check(dashboard.includes('b.querySelector("#metric-tickets")?"tickets-list"'),"mobile ticket card must focus ticket list");
console.log("UMX owner QA PASS: login module, owner routing, inquiry/ticket drilldown, recovery section");

const ticketSource=dashboard.slice(dashboard.indexOf("  function supportTicketRecord("),dashboard.indexOf("  function renderCustomers("));
function ticketHarness({fail=false}={}){
  const nodes=[],updates=[],receipts=[];
  function el(name,cls="",value=""){const node={name,cls,textContent:value,children:[],handlers:{},disabled:false,append(...xs){this.children.push(...xs)},appendChild(x){this.children.push(x)},addEventListener(k,fn){this.handlers[k]=fn},setAttribute(){},querySelector(){return null}};nodes.push(node);return node}
  const x={id:"qa-id",ticket_code:"TKT-1234567890",status:"open",requester_email:""};
  const client={from(){return{update(v){updates.push(v);return this},eq(){return this},select(){return this},async maybeSingle(){return fail?{data:null,error:{message:"test"}}:{data:{id:x.id,status:updates.at(-1).status},error:null}}}}};
  const ctx={el,document:{createTextNode:x=>x},fmtDate:()=>"",pill:()=>el("span"),client,statusStyle:()=>"",showTicketConfirmation:(...args)=>receipts.push(args),ticketSavePending:false};
  vm.createContext(ctx);vm.runInContext(ticketSource+"\nthis.make=supportTicketRecord;",ctx);ctx.make(x);
  return {x,updates,receipts,select:nodes.find(n=>n.name==="select"),confirm:nodes.find(n=>n.name==="button")};
}
const h=ticketHarness();
check(h.confirm.disabled,"confirmation enabled before selection");
h.select.value="acknowledged";h.select.handlers.change();
check(h.updates.length===0&&!h.confirm.disabled,"selection must not write to database");
await h.confirm.handlers.click();
check(h.updates.length===1&&h.x.status==="acknowledged"&&h.receipts.length===1,"confirmed update must save once then display receipt");
await h.confirm.handlers.click();check(h.updates.length===1,"duplicate confirmation wrote twice");
const f=ticketHarness({fail:true});f.select.value="resolved";f.select.handlers.change();await f.confirm.handlers.click();
check(f.x.status==="open"&&f.receipts.length===0,"failed update must not display success");
check(master.includes('data-section="ticket-confirmation"'),"dedicated owner confirmation view missing");
console.log("Owner ticket status confirmation QA PASS");

check(login.includes("if(ownerRequested())throw"),"owner-only link must never redirect customer to a different dashboard");
check(lock.files["mx-continuity/app/index.html"],"client access route must have a reviewed fingerprint");

check(dashboard.includes("reauth=1&next=")&&login.includes("params.get('reauth')!=='1'"),"failed session must require explicit reauthentication");
check(login.includes("[hidden]{display:none!important}"),"inactive login forms must stay hidden");
check(dashboard.includes("@supabase/supabase-js@2.118.0")&&!master.includes("@supabase/supabase-js@2.95.0"),"owner auth SDK version mismatch");

check(!dashboard.includes('"/mx-continuity/app/"')&&!master.includes('href="/mx-continuity/app/"'),"owner records must stay in owner workspace");
check(dashboard.includes("!isSandboxInvoice(x)")&&dashboard.includes("Test only; excluded from real totals"),"sandbox invoice separation missing");

check(login.includes('minlength="16"')&&login.includes('a.length<16'),"16-character password reset guard missing");
check(!login.includes("challengeAndVerify")&&!login.includes("id=\"mfa-form\""),"removed mandatory authenticator screen must not return");
check(login.includes("await openVerifiedDestination(destination)")&&login.includes("await openVerifiedDestination(await routeForRole"),"owner login routes must use verified account destination");
console.log("Owner password and role checks: PASS; mandatory UI authenticator step removed by owner request");

// Execute the actual owner intent and return-path functions for direct and callback routes.
const ownerRouteSource=login.slice(login.indexOf("const initialAuthCallback="),login.indexOf("const routeForRole="));
for(const [url,expectedOwner,expectedPath] of [
 ["https://theurbanmatrixlab.com/login",true,"/master.html"],
 ["https://theurbanmatrixlab.com/login.html?reauth=1&next=%2Fmaster.html",true,"/master.html"],
 ["https://theurbanmatrixlab.com/login?next=%2Fmaster%23customers",true,"/master.html#customers"],
 ["https://theurbanmatrixlab.com/login?next=https%3A%2F%2Fexample.com%2Fmaster",true,"/master.html"],
 ["https://theurbanmatrixlab.com/login?next=%2Fmx-continuity%2Fapp%2F",true,"/master.html"],
 ["https://theurbanmatrixlab.com/login?mode=invite",false,"/master.html"],
 ["https://theurbanmatrixlab.com/login?mode=recovery",false,"/master.html"]
]){
 const loc=new URL(url),ctx=vm.createContext({location:loc,URL,URLSearchParams});
 vm.runInContext(ownerRouteSource+";this.intent=ownerRequested();this.destination=ownerReturnPath();",ctx);
 check(ctx.intent===expectedOwner&&ctx.destination===expectedPath,"owner intent/return path regression: "+url);
}
console.log("Owner intent and safe return paths: 7/7 passed");

// Owner role remains mandatory even though the extra UI authenticator step was removed.
const roleCode=login.slice(login.indexOf("const routeForRole="),login.indexOf("async function openVerifiedDestination"));
for(const [role,membership,expected] of [["admin",{role:"origin",active:true},"/master.html"],["admin",{role:"origin",active:false},null],["customer",null,null],["admin",{role:"operator",active:true},null]]){
 const ctx=vm.createContext({ownerRequested:()=>true,ownerReturnPath:()=>"/master.html",supabase:{from:()=>({select(){return this},eq(){return this},async maybeSingle(){return {data:membership,error:null}}})}});
 vm.runInContext(roleCode+";this.route=routeForRole;",ctx);
 let result=null;try{result=await ctx.route(role,"synthetic-id")}catch{}check(result===expected,"owner role regression: "+role);
}
console.log("Owner role routing: 4/4 passed");
