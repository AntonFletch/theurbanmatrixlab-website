import fs from "node:fs";
import {fileURLToPath} from "node:url";
const read=p=>fs.readFileSync(new URL("../"+p,import.meta.url),"utf8");
function verify(page,js,home,css){
 const check=(ok,msg)=>{if(!ok)throw new Error(msg)};
 const locked=[["website-graphics-trio","$99"],["brand-starter-kit","$349"],["motion-logo","$109"],["short-promo-video","$149"],["three-social-clips","$299"],["domain-connection","$39 setup"],["business-email-setup","$59 setup"],["booking-integration","$99"],["secure-intake-form","From $99"],["payment-integration","From $149"],["analytics-setup","$99"],["business-launch-setup","$179","18"],["brand-visual-kit","$429","19"],["brand-in-motion","$519","19"],["promo-content-kit","$429","19"],["lead-capture-booking","$179","19"],["lead-to-payment-setup","$329","18"]];
 const cards=[...page.matchAll(/<article class="addon-card">([\s\S]*?)<\/article>/g)].map(m=>m[1]);
 check(cards.length===17,"17 illustrated cards required");
 locked.forEach(([id,price,savings],i)=>{const c=cards[i];check(c.includes('data-help="'+id+'"'),"card order: "+id);const actual=c.match(/<div class="addon-price">([^<]*)(?:<small>SAVE \$(\d+)<\/small>)?<\/div>/);check(actual&&actual[1].trim()===price&&actual[2]===savings,"locked price/savings: "+id);check(c.includes('class="addon-preview"')&&c.includes('href="#mxart-'+id+'"'),"locked illustration: "+id);check(js.includes('"'+id+'": [')&&js.includes('— '+price+'"'),"dialog price record: "+id)});
 const ids=[...page.matchAll(/data-help="([^"]+)"/g)].map(m=>m[1]);check(ids.length===19&&new Set(ids).size===19,"19 unique help controls");check(ids.includes("monthly-add-on-check-in")&&ids.includes("custom-add-on"),"dedicated care/custom sections");
 for(const token of ["MAKE YOUR WEBSITE DO MORE.","CREATIVE &amp; MEDIA","SETUP &amp; CUSTOMER TOOLS","ADD-ON BUNDLES","NEED A CUSTOM ADD-ON?",'class="addon-strip"','class="addon-custom"','<dialog class="addon-dialog"',"Monthly Add-on Check-In — $15/month per website.","up to 15 minutes","Not 24/7 monitoring","$50.17","$143","$274.17","not guaranteed rates","Online requests and checkout are currently unavailable","noindex,nofollow,noarchive"])check(page.includes(token),"missing page requirement "+token);
 for(const src of [page,home])for(const token of ["highest-priced eligible one-time MX add-on or bundle","One discount per order","overlapping services","starting-price work requires a written quote","Third-party costs, recurring fees and applicable taxes excluded."])check(src.includes(token),"discount rule missing "+token);
 for(const token of ["Filming and voiceover are not included","Unused time does not roll over","Sandbox testing and separate written live-release approval","No legal-compliance or complete-security guarantee","No external purchase or live feature"])check(js.includes(token),"scope requirement missing "+token);
 check(js.includes("Monthly Add-on Check-In — $15/month per website")&&js.includes("Custom Add-On — Quoted"),"care/custom locked pricing");
 check(!/<form[\s>]/i.test(page)&&!/\b(?:fetch|XMLHttpRequest|sendBeacon)\s*\(|stripe\.com\/checkout|checkoutEnabled\s*:\s*true/i.test(js+page),"no active submission, payment or network code");
 check(page.includes('href="#request"')&&js.includes("show(request, target)")&&js.includes("showModal()"),"informational quote dialog");
 check(css.includes("repeat(2,minmax(0,1fr))")&&css.includes("@media(max-width:350px)")&&css.includes(".addon-dialog"),"responsive design contract");
}
verify(read("add-ons.html"),read("assets/add-ons.js"),read("index.html"),read("assets/add-ons.css"));
console.log("PASS locked 19 add-ons, 17 illustrations, six savings, discount rules, scope and prelaunch restrictions");
