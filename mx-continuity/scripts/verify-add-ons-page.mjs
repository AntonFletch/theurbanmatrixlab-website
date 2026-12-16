import fs from "node:fs";
const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
function verify(page,js,home,css){
 const check=(ok,msg)=>{if(!ok)throw new Error(msg)};
 const locked=[["website-graphics-trio","$99"],["brand-starter-kit","$349"],["motion-logo","$109"],["short-promo-video","$149"],["three-social-clips","$299"],["domain-connection","$39 setup"],["business-email-setup","$59 setup"],["booking-integration","$99"],["secure-intake-form","From $99"],["payment-integration","From $149"],["analytics-setup","$99"],["business-launch-setup","$179","18"],["brand-visual-kit","$429","19"],["brand-in-motion","$519","19"],["promo-content-kit","$429","19"],["lead-capture-booking","$179","19"],["lead-to-payment-setup","$329","18"]];
 const cards=[...page.matchAll(/<article class="addon-card">([\s\S]*?)<\/article>/g)].map(m=>m[1]);
 check(cards.length===17,"17 illustrated cards required");
 locked.forEach(([id,price,savings],i)=>{const c=cards[i];check(c.includes('data-help="'+id+'"'),"card order: "+id);const actual=c.match(/<div class="addon-price">([^<]*)(?:<small>SAVE \$(\d+)<\/small>)?<\/div>/);check(actual&&actual[1].trim()===price&&actual[2]===savings,"locked price/savings: "+id);check(c.includes('class="addon-preview"')&&c.includes('href="#mxart-'+id+'"'),"locked illustration: "+id);const record=js.split('"'+id+'": [')[1]?.split('\n  ]')[0];check(record?.split('\n')[1]?.trim().endsWith('— '+price+'",'),"dialog price record: "+id)});
 const ids=[...page.matchAll(/data-help="([^"]+)"/g)].map(m=>m[1]);check(ids.length===19&&new Set(ids).size===19,"19 unique help controls");check(ids.includes("monthly-add-on-check-in")&&ids.includes("custom-add-on"),"dedicated care/custom sections");
 for(const token of ["MAKE YOUR WEBSITE DO MORE.","CREATIVE &amp; MEDIA","SETUP &amp; CUSTOMER TOOLS","ADD-ON BUNDLES","NEED A CUSTOM ADD-ON?",'class="addon-strip"','class="addon-custom"','<dialog class="addon-dialog"',"Monthly Add-on Check-In — $15/month per website.","up to 15 minutes","Not 24/7 monitoring","$50.17","$143","$274.17","not guaranteed rates","Online requests and checkout are currently unavailable","noindex,nofollow,noarchive"])check(page.includes(token),"missing page requirement "+token);
 for(const src of [page,home])for(const token of ["highest-priced eligible one-time MX add-on or bundle","One discount per order","overlapping services","starting-price work requires a written quote","Third-party costs, recurring fees and applicable taxes excluded."])check(src.includes(token),"discount rule missing "+token);
 for(const token of ["Filming and voiceover are not included","Unused time does not roll over","Sandbox testing and separate written live-release approval","No legal-compliance or complete-security guarantee","No external purchase or live feature"])check(js.includes(token),"scope requirement missing "+token);
 check(js.includes("Monthly Add-on Check-In — $15/month per website")&&js.includes("Custom Add-On — Quoted"),"care/custom locked pricing");
 check(!/<form[\s>]/i.test(page)&&!/\b(?:fetch|XMLHttpRequest|sendBeacon)\s*\(|stripe\.com\/checkout|checkoutEnabled\s*:\s*true/i.test(js+page),"no active submission, payment or network code");
 check(page.includes('href="#request"')&&js.includes("show(request, target)")&&js.includes("showModal()"),"informational quote dialog");
 check(css.includes("repeat(2,minmax(0,1fr))")&&css.includes("@media(max-width:350px)")&&css.includes(".addon-dialog"),"responsive design contract");
}
const page=read("add-ons.html"), js=read("assets/add-ons.js"), home=read("index.html"), css=read("assets/add-ons.css");
verify(page,js,home,css);
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
assert(page.includes('src="assets/mx-add-ons-approved-mark.svg"')&&read("assets/mx-add-ons-approved-mark.svg").includes('<circle'),"approved circular header mark");
assert(page.includes("selected eligible line, original MX fee, discount and net MX fee")&&home.includes("selected line, original MX fee, discount and net MX fee"),"discount order-line record");
assert(css.includes("border:1px solid #aeb0b7")&&css.includes("background:#0b0a0e"),"help-dialog visual lock");
const cents=n=>Math.round(n*100);
for(const [parts,bundle,saving] of [[[39,59,99],179,18],[[349,99],429,19],[[429,109],519,19],[[149,299],429,19],[[99,99],179,19],[[99,99,149],329,18]]) assert(parts.reduce((a,b)=>a+cents(b),0)-cents(bundle)===cents(saving),"bundle math");
assert(cents(39)+cents(11.17)===cents(50.17)&&cents(59)+cents(84)===cents(143)&&cents(179)+cents(11.17)+cents(84)===cents(274.17),"vendor example arithmetic");
console.log("PASS locked 19 add-ons, 17 illustrations, six savings, discount rules, scope and prelaunch restrictions");
