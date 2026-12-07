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
check(login.includes("target.pathname!=='/master.html'"), "owner redirect missing path guard");
check(dashboard.includes("next=\"+encodeURIComponent(next)"), "master access gate does not preserve record link");
check(master.includes("id=\"gate-login\""), "master access gate missing");
check(dashboard.includes("mx_project_inquiries")&&dashboard.includes("supportTicketRecord"),"record views missing");
check(master.includes("id=\"recovery-list\""),"recovery history missing");
check(!/sb_secret_|service_role|sk_live_/i.test(dashboard+login),"server credentials in public scripts");
check(dashboard.includes('critical?"bad":"warn","/master.html?ticket="'),"owner support alerts must open exact owner ticket, not client workspace");
check(dashboard.includes('x=>"/master.html?ticket="'),"owner activity must open exact support ticket");
check(dashboard.includes('b.querySelector("#metric-tickets")?"tickets-list"'),"mobile ticket card must focus ticket list");
console.log("UMX owner QA PASS: login module, owner routing, inquiry/ticket drilldown, recovery section");
