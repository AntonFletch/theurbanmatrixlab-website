// Explicit static asset allowlist; never publish backend source or internal evidence.
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, existsSync, rmSync, lstatSync } from 'node:fs';
import { resolve, dirname, relative, sep } from 'node:path';
const root=process.cwd();
const preview=process.argv[2]==='--mx-preview';
if(process.argv.length>3 || (process.argv.length===3&&!preview))throw Error('Unexpected argument');
const output=resolve(root,preview?'dist-mx-preview':'dist-public');
const manifest=[
  "404.html",
  "JeremyEmmons/accessibility.html",
  "JeremyEmmons/assets/art-01.jpg",
  "JeremyEmmons/assets/art-02.jpg",
  "JeremyEmmons/assets/art-03.jpg",
  "JeremyEmmons/assets/art-04.jpg",
  "JeremyEmmons/assets/art-05.jpg",
  "JeremyEmmons/assets/art-06.jpg",
  "JeremyEmmons/assets/art-07.jpg",
  "JeremyEmmons/assets/art-08.jpg",
  "JeremyEmmons/assets/art-09.jpg",
  "JeremyEmmons/assets/art-10.jpg",
  "JeremyEmmons/assets/jeremy-actual-signature.png",
  "JeremyEmmons/index.html",
  "JeremyEmmons/privacy.html",
  "JeremyEmmons/returns.html",
  "JeremyEmmons/script.js",
  "JeremyEmmons/shipping.html",
  "JeremyEmmons/store-config.js",
  "JeremyEmmons/styles.css",
  "JeremyEmmons/terms.html",
  "_headers",
  "_redirects",
  "about.html",
  "assets/anthony-missoula-overlook-mobile.jpg",
  "assets/anthony-missoula-overlook.jpg",
  "assets/umx-approved-homepage.png",
  "assets/umx-emblem-transparent.png",
  "assets/umx-firmament-intro.webp",
  "assets/umx-header-logo.png",
  "assets/umx-technology-cosmic-emblem.png",
  "favicon.svg",
  "index.html",
  "login.html",
  "master.css",
  "master.html",
  "master.js",
  "mx-continuity/404.html",
  "mx-continuity/_headers",
  "mx-continuity/about.html",
  "mx-continuity/add-ons.html",
  "mx-continuity/app/client-access.mjs",
  "mx-continuity/app/index.html",
  "mx-continuity/assets/add-ons.css",
  "mx-continuity/assets/add-ons.js",
  "mx-continuity/assets/contact-email.js",
  "mx-continuity/assets/intake-config.js",
  "mx-continuity/assets/mx-favicon.svg",
  "mx-continuity/assets/mx-hero-laptop.webp",
  "mx-continuity/assets/mx-logo-horizontal.svg",
  "mx-continuity/assets/mx-logo-stacked.svg",
  "mx-continuity/assets/qa-combined.mjs",
  "mx-continuity/assets/quote-draft.mjs",
  "mx-continuity/assets/site.js",
  "mx-continuity/assets/style.css",
  "mx-continuity/assets/submission-status.js",
  "mx-continuity/assets/support-config.js",
  "mx-continuity/assets/support-email.js",
  "mx-continuity/billing-return.html",
  "mx-continuity/calendar/index.html",
  "mx-continuity/cancellation.html",
  "mx-continuity/change-order.html",
  "mx-continuity/contact.html",
  "mx-continuity/index.html",
  "mx-continuity/live/index.html",
  "mx-continuity/live/live.css",
  "mx-continuity/live/live.js",
  "mx-continuity/monthly-care-authorization.html",
  "mx-continuity/ownership.html",
  "mx-continuity/privacy.html",
  "mx-continuity/project-order.html",
  "mx-continuity/qa-checkout.html",
  "mx-continuity/qa-combined.html",
  "mx-continuity/refunds.html",
  "mx-continuity/robots.txt",
  "mx-continuity/site.webmanifest",
  "mx-continuity/submission-status.html",
  "mx-continuity/support.html",
  "mx-continuity/terms.html",
  "mx-visibility/index.html",
  "privacy.html",
  "robots.txt",
  "sitemap.xml",
  "style.css",
  "terms.html",
  "umx-technology-mark.svg"
];
if(new Set(manifest).size!==manifest.length)throw Error('Duplicate public path');
const selected=preview?manifest.filter(p=>p.startsWith('mx-continuity/')):manifest;
const stage=mkdtempSync(output+'-stage-');
try {
 for(const source of selected){
  if(source.startsWith('.')||source.includes('..')||/^mx-continuity\/(operations|scripts|server-functions)\//.test(source))throw Error('Internal path refused: '+source);
  const src=resolve(root,source), dest=resolve(stage,preview?source.slice('mx-continuity/'.length):source);
  if(!src.startsWith(root+sep)||!dest.startsWith(stage+sep)||!lstatSync(src).isFile()||lstatSync(src).isSymbolicLink())throw Error('Invalid source: '+source);
  mkdirSync(dirname(dest),{recursive:true});copyFileSync(src,dest);
 }
 if(!existsSync(resolve(stage,'index.html')))throw Error('Missing homepage');
 if(existsSync(output))throw Error('Output already exists; clean only generated output before rebuilding');
 renameSync(stage,output);
 console.log('Published '+selected.length+' explicitly permitted files to '+relative(root,output));
} catch(e){rmSync(stage,{recursive:true,force:true});throw e;}
