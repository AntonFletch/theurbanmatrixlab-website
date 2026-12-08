/* UMX Master Command Center — owner-only oversight.
   Data access is granted by Supabase RLS; never use a service-role key here. */
"use strict";
(function () {
  const API_URL = "https://xdaxbueyftyljsrhabpx.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_eZ5ydFnC0SESdeT9Up_-0A_Mez9ljvZ";
  const $ = id => document.getElementById(id);
  let client;
  async function initClient(){
    const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.118.0");
    client=createClient(API_URL,PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
  }
  let owner = null;
  let db = {};
  let failures = {};
  let alerts = [];
  let activities = [];
  let active = "overview";
  let ticketSavePending=false;
  let ticketConfirmation=null;
  const currentDay = new Date();

  const specs = [
    ["mxProjectInquiries","mx_project_inquiries",'id,request_id,contact_name,contact_email,business_name,package_interest,project_details,status,source,is_test,created_at',"created_at",120],
    ["mxLeads","veil_leads",'id,business_name,contact_name,email,package_interest,problems,desired_features,status,created_at',"created_at",120],
    ["mxClients","veil_clients",'id,client_code,business_name,package_name,project_status,created_at',"created_at",120],
    ["mxTickets","veil_support_tickets",'id,ticket_code,requester_name,requester_email,subject,description,priority,source,status,created_at',"created_at",120],
    ["mxProjects","veil_projects",'id,name,status,created_at',"created_at",120],
    ["mxInvoices","veil_invoices",'id,invoice_no,client_id,amount_cents,status,paid_at,created_at',"created_at",120],
    ["mxHealth","veil_system_health",'id,component,status,last_checked_at,detail',"last_checked_at",80],
    ["mxLaunch","veil_launch_checklist",'item_code,label,status,detail,updated_at',"updated_at",120],
    ["mxRecovery","mx_recovery_health",'snapshot_id,created_at,schema_version,row_counts,restore_test_status,restore_test_at,restore_test_notes',"created_at",15],
    ["scheduler","mx_ops_scheduler_runs",'id,step,affected_count,detail,executed_at',"executed_at",100],
    ["monitorTargets","mx_ops_monitor_targets",'id,site_url,tier,is_active,care_entitled_until,created_at',"created_at",100],
    ["inspections","mx_ops_inspections",'id,inspection_type,status,scheduled_date,completed_at,detail,manual_review_status,mobile_test,desktop_test,form_test,security_test,backup_test,created_at',"created_at",120],
    ["mxInquiries","mx_client_inquiries",'id,subject,status,contact_name,created_at',"created_at",120],
    ["profiles","profiles",'id,"Full_Name","Email",role',"created_at",80],
  ];
  function rows(key) {return db[key] || [];}
  function available(key) {return !failures[key];}
  function n(key) {return available(key) ? String(rows(key).length) : "—";}
  function el(name,cls,text) { const e=document.createElement(name); if(cls)e.className=cls; if(text!==undefined)e.textContent=String(text); return e; }
  function append(id,node) {const root=$(id);if(root)root.appendChild(node);}
  function clear(id) {const root=$(id);if(root)root.replaceChildren();}
  function text(id,value) {if($(id))$(id).textContent=String(value);}
  function fmtDate(value) {if(!value)return "Not recorded"; const d=new Date(value); return Number.isFinite(d.getTime())?d.toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"}):String(value);}
  function usd(value) {return new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(Number(value)||0);}
  function statusStyle(value) {
    const s=String(value||"").toLowerCase();
    if (["paid","active","completed","healthy","ok","success","passed","done","resolved","approved","live","delivered","sent"].includes(s))return "good";
    if (["failed","failure","error","critical","blocked","cancelled","declined","unhealthy","overdue"].includes(s))return "bad";
    if (["pending","open","in_progress","scheduled","awaiting","review","needs_review","manual_review","warning"].includes(s))return "warn";
    return "neutral";
  }
  function pill(value,variant) {const p=el("span","pill "+(variant||statusStyle(value)),String(value||"Not recorded").replaceAll("_"," "));return p;}
  function empty(msg) {return el("div","empty",msg||"No records found in this connected source.");}
  function record(title,meta,detail,status,link) {
    const wrap=el("div","record"),head=el("div","record-head"),left=el("div");
    left.appendChild(el("strong","",title||"Untitled"));
    if(meta)left.appendChild(el("small","",meta));
    head.appendChild(left);
    if(status)head.appendChild(pill(status));
    wrap.appendChild(head);
    if(detail)wrap.appendChild(el("p","",String(detail).slice(0,450)));
    if(link && /^\/[a-z0-9/#?=&._-]*$/i.test(link)){const a=el("a","record-link",link.includes("?lead=")?"View inquiry ↗":link.includes("?ticket=")?"View support ticket ↗":"Open workspace ↗");a.href=link;wrap.appendChild(a);}
    return wrap;
  }
  function list(id,key,collection,mapFn,limit) {
    clear(id);if(key && !available(key)){append(id,el("div","error","Source unavailable: "+failures[key]));return;}
    const arr=(collection||[]).slice(0,limit||15);
    if(!arr.length){append(id,empty());return;}
    arr.forEach(x=>append(id,mapFn(x)));
  }
  function addAlert(title,detail,origin,severity,link) {
    alerts.push({title,detail,origin,severity:severity||"warn",link});
  }
  function buildAlerts() {
    alerts=[];
    if(available("mxProjectInquiries"))rows("mxProjectInquiries").filter(x=>!x.is_test && x.status==="new").forEach(x=>{
      addAlert("New MX project inquiry: "+(x.business_name||"Customer"),"Package: "+(x.package_interest||"not recorded")+" · "+fmtDate(x.created_at),"MX Continuity Inquiries","warn","/master.html?lead="+encodeURIComponent(x.id)+"#customers");
    });
    if(available("mxTickets"))rows("mxTickets").filter(x=>!["closed","resolved","completed","cancelled"].includes(String(x.status).toLowerCase())).forEach(x=>{
      const critical=["critical","urgent","high"].includes(String(x.priority).toLowerCase());
      addAlert(x.subject||"Open support ticket","Ticket "+(x.ticket_code||"")+" · "+fmtDate(x.created_at),"MX Continuity Support",critical?"bad":"warn","/master.html?ticket="+encodeURIComponent(x.id)+"#customers");
    });
    if(available("mxHealth"))rows("mxHealth").filter(x=>["failed","error","critical","unhealthy","degraded","warning"].includes(String(x.status).toLowerCase())).forEach(x=>addAlert(x.component||"System health issue",String(x.detail||"Requires review"),"System health","bad"));
    if(available("inspections"))rows("inspections").filter(x=>["failed","error","critical"].includes(String(x.status).toLowerCase()) || ["failed","rejected"].includes(String(x.manual_review_status).toLowerCase())).forEach(x=>addAlert("Website inspection needs review",String(x.inspection_type||"Check")+" · "+fmtDate(x.completed_at||x.created_at),"Monitoring","bad","/master.html#monitoring"));
    if(available("scheduler"))rows("scheduler").filter(x=>["failed","error"].includes(String(x.step).toLowerCase())).forEach(x=>addAlert("Automation run failed",String(x.detail||"Scheduler error")+" · "+fmtDate(x.executed_at),"MX scheduler","bad"));
    alerts.sort((a,b)=>(a.severity==="bad"?0:1)-(b.severity==="bad"?0:1));
  }
  function buildActivity() {
    const items=[];
    const add=(key,itemsHere,stamp,title,description,link)=>{if(available(key))(itemsHere||[]).forEach(x=>{const date=x[stamp];if(date)items.push({date,title:title(x),description:description(x),link:typeof link==="function"?link(x):link});});};
    add("scheduler",rows("scheduler"),"executed_at",x=>"MX scheduler: "+x.step,x=>x.detail||"Run recorded","");
    add("inspections",rows("inspections"),"created_at",x=>"Website check: "+(x.inspection_type||"Inspection"),x=>x.status||"Status unrecorded","/master.html#monitoring");
    add("mxTickets",rows("mxTickets"),"created_at",x=>"MX Continuity ticket: "+(x.ticket_code||"New ticket"),x=>x.subject||"Support",x=>"/master.html?ticket="+encodeURIComponent(x.id)+"#customers");
    add("mxLeads",rows("mxLeads"),"created_at",x=>"MX Continuity lead",x=>x.business_name||"Lead received","/master.html#customers");
    if(available("mxProjectInquiries"))rows("mxProjectInquiries").forEach(x=>items.push({
      date:x.created_at,
      title:"MX Continuity project inquiry"+(x.is_test?" (test)":""),
      description:(x.business_name||"New inquiry")+" · "+(x.package_interest||"Package unspecified"),
      link:"/master.html?lead="+encodeURIComponent(x.id)+"#customers"
    }));
    add("mxInvoices",rows("mxInvoices"),"created_at",x=>"MX Continuity invoice: "+(x.invoice_no||"New"),x=>x.status||"Status pending","/master.html#finance");
    activities=items.sort((a,b)=>new Date(b.date)-new Date(a.date));
  }
  function isSandboxInvoice(x) {return /^(?:QA-MXC-|MC-TEST-)/i.test(String(x.invoice_no||""))||rows("mxClients").some(c=>c.id===x.client_id&&/^(?:QA-MXC-|MC-SANDBOX-)/i.test(String(c.client_code||"")));}
  function paidTotal() {
    let amount=0;
    if(available("mxInvoices"))rows("mxInvoices").filter(x=>!isSandboxInvoice(x)&&String(x.status).toLowerCase()==="paid").forEach(x=>amount+=(Number(x.amount_cents)||0)/100);
    return amount;
  }
  function renderBusinesses(id) {
    clear(id);
    const configs=[
      {code:"MX",name:"MX Continuity",state:"Website inquiry and support records connected",stateStyle:"info",detail:"Website intake and support tickets are connected. Customer checkups require an activated and authorized care account.",stat:n("mxClients")+" clients · "+n("mxTickets")+" support tickets",links:[["Open client center","/master.html#customers"],["Website","/mx-continuity/"]]},
      {code:"MX",name:"MX Visibility",state:"In preparation",stateStyle:"warn",detail:"Search optimization and local business visibility. No independent operating data feed is connected yet.",stat:"No tracked revenue or customers connected",links:[["Open website","/mx-visibility/"]]}
    ];
    configs.forEach(c=>{
      const card=el("article","business-card");
      card.appendChild(el("div","iconmark",c.code));card.appendChild(el("h3","",c.name));
      card.appendChild(pill(c.state,c.stateStyle));
      card.appendChild(el("p","",c.detail));card.appendChild(el("div","card-stat",c.stat));
      const actions=el("div","card-actions");
      c.links.forEach(l=>{const a=el("a","",l[0]+" ↗");a.href=l[1];actions.appendChild(a);});
      card.appendChild(actions);append(id,card);
    });
  }
  function renderOverview() {
    text("metric-alerts",String(alerts.length));
    text("metric-tickets",available("mxTickets")?rows("mxTickets").filter(x=>!["closed","resolved","completed","cancelled"].includes(String(x.status).toLowerCase())).length:"—");
    text("metric-inquiries",n("mxProjectInquiries"));
    text("metric-inspections",n("inspections"));
    text("metric-paid",available("mxInvoices")?usd(paidTotal()):"—");
    text("metric-runs",n("scheduler"));
    text("metric-profiles",n("profiles"));
    renderBusinesses("overview-businesses");
    renderBusinesses("businesses-grid");
    list("overview-alerts",null,alerts,x=>record(x.title,x.origin,x.detail,x.severity==="bad"?"Critical":"Review",x.link),5);
    list("overview-activity",null,activities,x=>record(x.title,fmtDate(x.date),x.description,null,x.link),7);
  }
  function renderAlerts() {
    text("alert-counter",alerts.length||"");
    text("alert-summary",alerts.length===0?"None found in available sources":alerts.length+" flagged");
    list("alerts-list",null,alerts,x=>record(x.title,x.origin,x.detail,x.severity==="bad"?"Critical":"Review",x.link),100);
    clear("alert-coverage");
    ["mxTickets","mxHealth","inspections","scheduler","mxInvoices"].forEach(key=>{
      const row=el("div");row.appendChild(el("strong","",key.replace(/([A-Z])/g," $1").replace(/^./,s=>s.toUpperCase())));
      row.appendChild(el("small","",available(key)?"Connected records readable":"Unavailable: "+failures[key]));append("alert-coverage",row);
    });
  }
  function automationCard(title,description,status,style,details) {
    const card=el("article","automation-card");
    card.appendChild(el("h3","",title));card.appendChild(pill(status,style));
    card.appendChild(el("p","",description));card.appendChild(el("small","",details||""));
    return card;
  }
  function renderAutomation() {
    clear("automation-cards");
    const runs=rows("scheduler");
    const last=runs[0];
    const targetCount=rows("monitorTargets").filter(x=>x.is_active).length;
    const haveRun=available("scheduler") && !!last;
    append("automation-cards",automationCard("MX Continuity Scheduled Checkups","Recorded website-check scheduler executions and last run.",haveRun?"Run history recorded":available("scheduler")?"No runs recorded":"Source unavailable",haveRun?"info":"warn",haveRun?"Last: "+fmtDate(last.executed_at):"No confirmed execution"));
    append("automation-cards",automationCard("Website Monitoring","Authorized monitored sites and recorded inspection results.",available("monitorTargets")?targetCount+" active target(s)":"Source unavailable",targetCount>0?"info":"warn",available("inspections")?rows("inspections").length+" inspections recorded":"Inspection source unavailable"));
    append("automation-cards",automationCard("Component Health Checks","Status history recorded by the MX system, if reporting has been configured.",available("mxHealth")&&rows("mxHealth").length?"Health records found":"No health records",rows("mxHealth").length?"info":"warn",rows("mxHealth").length?"Latest: "+fmtDate(rows("mxHealth")[0].last_checked_at):"A scheduled health monitor is not confirmed"));
    const newestRecovery=rows("mxRecovery")[0];
    const recoveryFresh=newestRecovery&&Date.now()-new Date(newestRecovery.created_at).getTime()<36*3600*1000;
    const recoveryPassed=newestRecovery?.restore_test_status==="passed";
    append("automation-cards",automationCard("MX Private Recovery Snapshots",
      "Daily same-database snapshots and isolated restore checks; NOT an off-site disaster backup.",
      !available("mxRecovery")?"Source unavailable":!newestRecovery?"No snapshot":!recoveryPassed?"Restore test needs attention":!recoveryFresh?"Last snapshot overdue":"Recovery test passed",
      recoveryPassed&&recoveryFresh?"info":"warn",
      newestRecovery?"Latest: "+fmtDate(newestRecovery.restore_test_at||newestRecovery.created_at)+" · "+newestRecovery.schema_version:"No verified snapshot"));
    append("automation-cards",automationCard("MX Outlook Owner Alerts","Owner Outlook notification delivery is awaiting automatic worker configuration.","Delivery not verified here","warn","Manual delivery verified; automated queue delivery remains unverified."));
    append("automation-cards",automationCard("MX Project Inquiries","Owner-visible submitted website inquiries and record status.",available("mxProjectInquiries")?rows("mxProjectInquiries").length+" recorded":"Source unavailable",rows("mxProjectInquiries").length?"info":"warn","Secure inquiry records are connected; automated email delivery remains unverified."));
    list("scheduler-list","scheduler",runs,x=>record("Scheduler step: "+x.step,fmtDate(x.executed_at)+" · affected "+(x.affected_count??0),x.detail,"Recorded"),60);
  }
  // Owner-visible reachability checks use same-origin public pages only.
  // These are separate from customer monitoring and never imply launch readiness.
  let publicCheckGeneration=0;
  async function checkPublicSites() {
    const generation=++publicCheckGeneration;
    const sites=[
      ["UMX Technology","/","UMX Technology | The Urban Matrix Lab"],
      ["MX Continuity","/mx-continuity/","Website Design &amp; Maintenance | MX Continuity"],
      ["MX Visibility","/mx-visibility/","MX Visibility | Search Visibility & SEO"]
    ];
    clear("public-sites-list");
    append("public-sites-list",empty("Checking public websites…"));
    const results=await Promise.all(sites.map(async ([name,path,expectedTitle])=>{
      const controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),10000);
      try {
        const response=await fetch(path,{method:"GET",cache:"no-store",credentials:"same-origin",signal:controller.signal});
        const html=await response.text();
        const matched=html.includes("<title>"+expectedTitle+"</title>");
        return {name,path,status:response.ok&&matched?"Reachable":response.ok?"Unexpected page":"Unavailable",code:response.status};
      } catch {
        return {name,path,status:"Unavailable",code:null};
      } finally {clearTimeout(timeout);}
    }));
    if(generation!==publicCheckGeneration)return;
    clear("public-sites-list");
    results.forEach(s=>append("public-sites-list",record(s.name,s.path,s.code?"HTTP "+s.code+" · title verified only when reachable":"Request failed",s.status,s.path)));
  }
  function renderMonitoring() {
    list("recovery-list","mxRecovery",rows("mxRecovery"),x=>record("Recovery "+(x.restore_test_status||"unknown"),fmtDate(x.created_at)+" · "+x.schema_version,
      "Saved row counts: "+Object.entries(x.row_counts||{}).map(([k,v])=>k+" "+v).join(" · ")+". Same-database only; no off-site disaster backup.",x.restore_test_status),10);
    list("targets-list","monitorTargets",rows("monitorTargets"),x=>record(x.site_url||"Monitored site","Care until "+(x.care_entitled_until||"not recorded"),"Tier: "+(x.tier||"not recorded"),x.is_active?"Active":"Inactive"),50);
    list("health-list","mxHealth",rows("mxHealth"),x=>record(x.component||"System",fmtDate(x.last_checked_at),x.detail,x.status),50);
    list("inspections-list","inspections",rows("inspections"),x=>{
      const checks=["mobile","desktop","form","security","backup"].map(k=>k+": "+(x[k+"_test"]||"not recorded")).join(" · ");
      return record(x.inspection_type||"Website inspection",fmtDate(x.completed_at||x.created_at),checks+(x.detail?" · "+x.detail:""),x.status||"Not recorded");
    },70);
    list("launch-list","mxLaunch",rows("mxLaunch"),x=>record(x.label||x.item_code,fmtDate(x.updated_at),x.detail,x.status),70);
  }
  
  // Owner-only inquiry estimate. Never creates invoices, changes records, or authorizes payment.
  function addOwnerQuotePreview(root, inquiry, createElement) {
    const el=createElement;
    const button=el("button","button subtle","Review draft quote");
    button.type="button";
    const panel=el("div","");panel.hidden=true;
    const status=el("p","","");status.setAttribute("aria-live","polite");
    root.appendChild(button);root.appendChild(panel);root.appendChild(status);
    let initialized=false;
    button.addEventListener("click",async()=>{
      if(initialized){panel.hidden=!panel.hidden;button.setAttribute("aria-expanded",String(!panel.hidden));return;}
      button.disabled=true;status.textContent="Loading quote preview…";
      try{
        const {ADDONS,planDraft,inquiryDraftInput,verifyInvoiceDraft}=await import("/mx-continuity/assets/quote-draft.mjs");
        const initial=inquiryDraftInput(inquiry);
        if(!initial.packageId){status.textContent="Package not recognized. Review the original inquiry manually.";return;}
        const intro=el("p","","Draft estimate only — review scope and obtain written approval. No invoice or payment is created.");
        panel.appendChild(intro);
        if(initial.unrecognizedCount)panel.appendChild(el("p","","Some add-on text was not recognized. Verify the original request manually."));
        const selected=new Set(initial.addonIds);
        const picks=el("div","");
        for(const item of ADDONS){
          const label=el("label","inquiry-status"), input=el("input","");
          input.type="checkbox";input.checked=selected.has(item.id);input.value=item.id;
          label.appendChild(input);label.appendChild(document.createTextNode(" "+item.title));picks.appendChild(label);
          input.addEventListener("change",()=>{if(input.checked)selected.add(item.id);else selected.delete(item.id);render();});
        }
        panel.appendChild(picks);
        const careLabel=el("label","inquiry-status"),care=el("input","");
        care.type="checkbox";careLabel.appendChild(care);careLabel.appendChild(document.createTextNode(" Include optional monthly website care in estimate"));panel.appendChild(careLabel);
        const countLabel=el("label","inquiry-status","Number of websites for optional add-on check-in ");
        const count=el("select","");for(let i=1;i<=100;i++){const option=el("option","",String(i));option.value=String(i);count.appendChild(option);}
        count.value="1";countLabel.appendChild(count);panel.appendChild(countLabel);
        const totals=el("div","");totals.setAttribute("aria-live","polite");panel.appendChild(totals);
        const money=c=>c===null?"Manual quote required":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
        const warnings={custom_package_quote:"Custom package requires a written quote.",overlapping_deliverables:"Overlapping deliverables selected. Resolve duplicates before pricing.",scope_and_price_confirmation:"Starting-price or custom scope requires written confirmation.",care_consent_required:"Monthly care requires separate customer authorization.",check_in_consent_required:"Monthly add-on check-in requires separate authorization for each website."};
        const verifyButton=el("button","button subtle","Verify itemized draft");
        verifyButton.type="button";
        const verified=el("div","");verified.setAttribute("aria-live","polite");
        panel.appendChild(verifyButton);panel.appendChild(verified);
        const saveButton=el("button","button subtle","Save nonpayable draft");
        saveButton.type="button";saveButton.disabled=true;
        const historyButton=el("button","button subtle","Saved drafts");historyButton.type="button";
        const saveStatus=el("p","","");saveStatus.setAttribute("aria-live","polite");
        const savedList=el("div","");savedList.setAttribute("aria-live","polite");
        panel.appendChild(saveButton);panel.appendChild(historyButton);panel.appendChild(saveStatus);panel.appendChild(savedList);
        let revision=0,verifiedSelection=null,saving=false;
        const requestIds=new Map(),savedKeys=new Set();
        const options=()=>({packageId:initial.packageId,addonIds:[...selected],websiteCount:Number(count.value),careRequested:care.checked});
        const keyFor=o=>JSON.stringify({...o,addonIds:[...o.addonIds].sort()});
        const syncSave=()=>{saveButton.disabled=saving||!verifiedSelection||savedKeys.has(keyFor(verifiedSelection));};
        const reloadDrafts=async()=>{
          historyButton.disabled=true;savedList.replaceChildren(el("p","","Loading saved drafts…"));
          try{
            const {data,error}=await client.rpc("mx_list_invoice_drafts",{p_inquiry_id:inquiry.id});
            if(error||!Array.isArray(data))throw Error("read_failed");
            savedList.replaceChildren();
            if(!data.length)savedList.appendChild(el("p","","No saved drafts for this inquiry."));
            for(const row of data){
              if(row.inquiry_id!==inquiry.id||row.manifest?.status!=="draft_only"||row.manifest?.payment_authorized!==false)throw Error("invalid_draft_record");
              savedList.appendChild(el("p","",(row.is_test?"TEST · ":"")+fmtDate(row.created_at)+" · "+row.id+" · Setup "+money(row.manifest.setup_estimate_cents)+" · Monthly "+money(row.manifest.monthly_estimate_cents)+" · Not payable"));
            }
          }catch{savedList.replaceChildren(el("p","","Saved drafts unavailable. Retry to refresh."));}
          finally{historyButton.disabled=false;}
        };
        historyButton.addEventListener("click",reloadDrafts);
        saveButton.addEventListener("click",async()=>{
          if(saveButton.disabled||!verifiedSelection||saving)return;
          const snapshot=verifiedSelection, key=keyFor(snapshot);
          if(!requestIds.has(key))requestIds.set(key,crypto.randomUUID());
          saving=true;syncSave();saveStatus.textContent="Saving a private nonpayable draft…";
          try{
            const {data,error}=await client.rpc("mx_save_invoice_draft",{p_request_id:requestIds.get(key),p_inquiry_id:inquiry.id,p_package:snapshot.packageId,p_addons:snapshot.addonIds,p_website_count:snapshot.websiteCount,p_care_requested:snapshot.careRequested});
            if(error)throw Error("save_failed");
            if(!data?.id||data.inquiry_id!==inquiry.id||data.is_test!==Boolean(inquiry.is_test)||!verifyInvoiceDraft(snapshot,data.manifest)){
              saveStatus.textContent="A save was returned but its verification failed. Review saved drafts before retrying; do not bill.";return;
            }
            savedKeys.add(key);saveStatus.textContent="Nonpayable draft saved · "+data.id;await reloadDrafts();
          }catch{saveStatus.textContent="Save not confirmed. Retry the same selection to recover the existing request.";}
          finally{saving=false;syncSave();}
        });
        verifyButton.addEventListener("click",async()=>{
          const ownRevision=++revision, current=options();
          verifiedSelection=null;syncSave();
          verified.replaceChildren(el("p","","Checking database pricing…"));verifyButton.disabled=true;
          try{
            const {data,error}=await client.rpc("mx_combined_invoice_draft",{p_package:current.packageId,p_addons:current.addonIds,p_website_count:current.websiteCount,p_care_requested:current.careRequested});
            if(ownRevision!==revision)return;
            if(error||!verifyInvoiceDraft(current,data))throw Error("draft_mismatch");
            verifiedSelection=current;syncSave();
            verified.replaceChildren(el("p","","Server-verified itemized draft — not payable."));
            verified.appendChild(el("p","",data.promotion_pending?"Promotion pending written scope.":"Verified promotion: "+money(data.promotion_discount_cents)+" · Setup after promotion: "+money(data.setup_after_promotion_cents)));
            for(const [label,lines] of [["One-time setup items",data.setup_lines],["Optional monthly items",data.monthly_lines]]){
              verified.appendChild(el("strong","",label));
              if(!lines.length)verified.appendChild(el("p","","None"));
              for(const line of lines)verified.appendChild(el("p","",line.name+" · "+line.quantity+" × "+money(line.unit_cents)+" · "+money(line.line_total_cents)));
            }
          }catch{if(ownRevision===revision)verified.replaceChildren(el("p","","Database pricing could not be verified. Do not approve or bill this draft."));}
          finally{if(ownRevision===revision)verifyButton.disabled=false;}
        });
        function render(){
          revision++;verifiedSelection=null;syncSave();verified.replaceChildren();verifyButton.disabled=false;
          const draft=planDraft(options());
          totals.replaceChildren();
          totals.appendChild(el("p","","Setup estimate: "+(draft.setupIsStarting&&draft.setupEstimateCents!==null?"From ":"")+money(draft.setupEstimateCents)));
          totals.appendChild(el("p","",draft.promotionPending?"10% promotion: final written quote required.":"10% promotion savings: "+money(draft.promotionDiscountCents)+" · Setup after promotion: "+money(draft.setupAfterPromotionCents)));
          totals.appendChild(el("p","","Optional monthly estimate: "+money(draft.monthlyEstimateCents)));
          for(const warning of draft.review)totals.appendChild(el("p","",warnings[warning]||"Manual review required."));
          totals.appendChild(el("p","","Provider fees excluded. Confirm package scope and included services before approving any add-on. No payment is authorized. Save a private draft only after verification."));
        }
        care.addEventListener("change",render);count.addEventListener("change",render);
        render();initialized=true;panel.hidden=false;button.setAttribute("aria-expanded","true");status.textContent="";
      }catch{panel.replaceChildren();panel.hidden=true;status.textContent="Draft preview unavailable. No changes saved. Retry when ready.";}
      finally{button.disabled=false;}
    });
    button.setAttribute("aria-expanded","false");
  }
  
  function projectInquiryRecord(x) {
    const card=el("details","record inquiry-record");
    card.id="lead-"+x.id;
    const summary=el("summary","record-head"), info=el("div");
    info.appendChild(el("strong","",x.business_name||"Business not provided"));
    info.appendChild(el("small","",(x.contact_name||"Contact not provided")+" · "+fmtDate(x.created_at)));
    summary.appendChild(info);
    summary.appendChild(pill(x.is_test?"TEST":x.status,x.is_test?"warn":null));
    card.appendChild(summary);
    const body=el("div","inquiry-details");
    const item=(label,value)=>{const p=el("p","");p.appendChild(el("strong","",label+": "));p.appendChild(document.createTextNode(String(value||"Not provided")));body.appendChild(p);};
    item("Package",x.package_interest);
    item("Contact",x.contact_name);
    item("Email",x.contact_email);
    item("Project details",x.project_details);
    item("Received",fmtDate(x.created_at));
    addOwnerQuotePreview(body,x,el);
    if(x.is_test)item("Test record","Controlled sandbox inquiry; not a real customer enrollment or paid order.");
    const actions=el("div","record-actions");
    if(x.contact_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.contact_email)) {
      const mail=el("a","record-link","Reply to contact ↗");
      mail.href="mailto:"+encodeURIComponent(x.contact_email)+"?subject="+encodeURIComponent("Re: MX Continuity project inquiry");
      actions.appendChild(mail);
    }
    const deep=el("a","record-link","Link to this inquiry ↗");
    deep.href="/master.html?lead="+encodeURIComponent(x.id)+"#customers";
    actions.appendChild(deep);
    body.appendChild(actions);
    const label=el("label","inquiry-status","Inquiry status ");
    const select=el("select","");
    ["new","reviewing","contacted","closed"].forEach(value=>{const option=el("option","",value.replaceAll("_"," "));option.value=value;select.appendChild(option);});
    select.value=x.status;
    select.addEventListener("change",async ()=>{
      const previous=x.status;
      select.disabled=true;
      const {data,error}=await client.from("mx_project_inquiries").update({status:select.value}).eq("id",x.id).select("id,status").maybeSingle();
      select.disabled=false;
      if(error||!data){select.value=previous;window.alert("Status was not saved. Please retry.");return;}
      x.status=data.status;
      const tag=summary.querySelector(".pill");
      if(tag && !x.is_test){tag.textContent=data.status;tag.className="pill "+statusStyle(data.status);}
    });
    label.appendChild(select);
    body.appendChild(label);
    card.appendChild(body);
    return card;
  }
  function supportTicketRecord(x){
    const card=el("details","record inquiry-record");
    card.id="ticket-"+x.id;
    const summary=el("summary","record-head"),info=el("div");
    info.appendChild(el("strong","",x.subject||"Support request"));
    info.appendChild(el("small","",(x.ticket_code||"Ticket")+" · "+fmtDate(x.created_at)+" · "+(x.requester_name||"Customer")));
    summary.append(info,pill(x.status));
    card.appendChild(summary);
    const body=el("div","inquiry-details");
    const item=(name,value)=>{const p=el("p","");p.appendChild(el("strong","",name+": "));p.appendChild(document.createTextNode(String(value||"Not supplied")));body.appendChild(p);};
    item("Ticket",x.ticket_code);item("Contact",x.requester_name);item("Email",x.requester_email);
    item("Priority",x.priority);item("Source",x.source);item("Description",x.description);
    const actions=el("div","record-actions");
    if(x.requester_email&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(x.requester_email)){
      const email=el("a","record-link","Reply to customer ↗");
      email.href="mailto:"+encodeURIComponent(x.requester_email)+"?subject="+encodeURIComponent("Re: "+(x.ticket_code||"MX Continuity support"));
      actions.append(email);
    }
    const link=el("a","record-link","Link to this ticket ↗");link.href="/master.html?ticket="+encodeURIComponent(x.id)+"#customers";actions.append(link);
    body.append(actions);
    const label=el("label","inquiry-status","Ticket status ");
    const select=el("select","");
    ["open","acknowledged","working","waiting_on_client","resolved","closed"].forEach(value=>{
      const opt=el("option","",value.replaceAll("_"," "));opt.value=value;select.append(opt);
    });
    select.value=x.status;
    const confirm=el("button","button","Confirm status change");confirm.type="button";confirm.disabled=true;
    const feedback=el("p","mini-status","Select a status, then confirm to save.");feedback.setAttribute("role","status");
    let saving=false;
    select.addEventListener("change",()=>{
      confirm.disabled=select.value===x.status;
      feedback.textContent=confirm.disabled?"No unsaved changes.":"Status selected. Confirm to save.";
    });
    confirm.addEventListener("click",async ()=>{
      if(saving||select.value===x.status)return;
      const old=x.status,desired=select.value;
      saving=true;ticketSavePending=true;select.disabled=true;confirm.disabled=true;feedback.textContent="Saving status…";
      try{
        const {data,error}=await client.from("veil_support_tickets").update({status:desired}).eq("id",x.id).eq("status",old).select("id,status").maybeSingle();
        if(error||data?.id!==x.id||data.status!==desired)throw new Error("Status was not confirmed. Refresh and try again.");
        x.status=data.status;
        const tag=summary.querySelector(".pill");
        if(tag){tag.textContent=data.status.replaceAll("_"," ");tag.className="pill "+statusStyle(data.status);}
        feedback.textContent="Status saved.";
        showTicketConfirmation(x,old);
      }catch(e){feedback.textContent="Unable to confirm status update. Refresh before retrying.";}
      finally{saving=false;ticketSavePending=false;select.disabled=false;confirm.disabled=select.value===x.status;}
    });
    label.append(select);body.append(label,confirm,feedback);card.append(body);return card;

  }
  function renderCustomers() {
    list("tickets-list","mxTickets",rows("mxTickets"),x=>supportTicketRecord(x),40);
    const merged=[...rows("mxClients").map(x=>({title:x.business_name,meta:"Client · "+(x.package_name||"Package unrecorded"),status:x.project_status,date:x.created_at})),...rows("mxProjects").map(x=>({title:x.name,meta:"Project",status:x.status,date:x.created_at}))].sort((a,b)=>new Date(b.date)-new Date(a.date));
    clear("mx-clients-list");if(!available("mxClients")||!available("mxProjects"))append("mx-clients-list",el("div","error","One or more MX Continuity client sources are unavailable."));else if(!merged.length)append("mx-clients-list",empty());else merged.slice(0,35).forEach(x=>append("mx-clients-list",record(x.title,x.meta+" · "+fmtDate(x.date),"",x.status,"/master.html#customers")));
    clear("leads-list");
    if(!available("mxProjectInquiries"))append("leads-list",el("div","error","MX project inquiry records unavailable: "+failures.mxProjectInquiries));
    else {
      const inquiries=rows("mxProjectInquiries");
      if(!inquiries.length && !rows("mxLeads").length)append("leads-list",empty("No MX Continuity project inquiries have been recorded."));
      inquiries.slice(0,100).forEach(x=>append("leads-list",projectInquiryRecord(x)));
      if(available("mxLeads"))rows("mxLeads").slice(0,35).forEach(x=>append("leads-list",record(x.business_name||"Older intake lead","Legacy lead · "+fmtDate(x.created_at),"Package: "+(x.package_interest||"not recorded")+" · "+(x.email||"no email"),x.status,"/master.html#customers")));
      else append("leads-list",el("div","error","Older intake lead source unavailable."));
    }
    list("client-inquiries-list","mxInquiries",rows("mxInquiries"),x=>record(x.subject||"Customer site inquiry",(x.contact_name||"Customer")+" · "+fmtDate(x.created_at),"Received from a client's website, not MX Continuity's sales form.",x.status,"/master.html#customers"),50);
  }
  function renderFinance() {
    const m=rows("mxInvoices");
    text("finance-mx",available("mxInvoices")?usd(m.filter(x=>!isSandboxInvoice(x)).reduce((sum,x)=>sum+(Number(x.amount_cents)||0)/100,0)):"—");
    text("finance-paid",available("mxInvoices")?usd(paidTotal()):"—");
    list("mx-invoices-list","mxInvoices",m,x=>record((isSandboxInvoice(x)?"Sandbox invoice ":"Invoice ")+(x.invoice_no||""),fmtDate(x.created_at),usd((Number(x.amount_cents)||0)/100)+(isSandboxInvoice(x)?" · Test only; excluded from real totals":""),x.status,"/master.html#finance"),50);
  }
  function renderActivity() {list("activity-list",null,activities,x=>record(x.title,fmtDate(x.date),x.description,null,x.link),90);}
  function renderAccess() {
    text("identity-name",owner.profile.Full_Name||"UMX owner");
    text("identity-email",owner.user.email||owner.profile.Email||"");
    text("identity-role","UMX "+owner.profile.role+" · MX "+owner.member.role);
    text("access-profile-count",n("profiles")+" profiles");
    list("profiles-list","profiles",rows("profiles"),x=>record(x.Full_Name||x.Email||"Account",x.role||"Unknown role",x.Email||"No email stored","Authorized profile"),80);
    clear("sources-list");
    specs.forEach(s=>{
      const node=el("div");
      node.appendChild(el("strong","",s[1]));
      node.appendChild(el("small","",available(s[0])?rows(s[0]).length+" records loaded (max "+s[5]+")":"Unavailable: "+failures[s[0]]));
      append("sources-list",node);
    });
  }
  function showTicketConfirmation(ticket,previous){
    ticketConfirmation={id:ticket.id,code:ticket.ticket_code,status:ticket.status};
    text("ticket-confirmation-heading","✓ Ticket status successfully updated");
    text("ticket-confirmation-reference","Ticket: "+(ticket.ticket_code||"Reference unavailable"));
    text("ticket-confirmation-detail","Previous status: "+previous.replaceAll("_"," ")+" · New status: "+ticket.status.replaceAll("_"," "));
    showTab("ticket-confirmation");
    $("ticket-confirmation-heading").focus();
  }
  function showTab(name) {
    if(name==="ticket-confirmation"&&!ticketConfirmation)name="customers";
    if(!document.querySelector('[data-section="'+name+'"]'))name="overview";
    active=name;
    document.querySelectorAll("[data-section]").forEach(s=>s.hidden=s.dataset.section!==name);
    document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===name));
    if(window.location.hash!=="#"+name)history.replaceState(null,"","#"+name);
    $("sidebar").classList.remove("open");
    $("mobile-nav").setAttribute("aria-expanded","false");
    window.scrollTo({top:0,behavior:"auto"});
  }
  async function loadAll() {
    if(ticketSavePending||$("refresh").disabled)return;
    const btn=$("refresh");btn.disabled=true;text("sync-text","Refreshing UMX OS records…");
    const response=await Promise.all(specs.map(async spec=>{
      const [key,table,columns,order,limit]=spec;
      try {
        const {data,error}=await client.from(table).select(columns).order(order,{ascending:false}).limit(limit);
        if(error)throw error;
        return {key,data:data||[],error:null};
      }catch(e){return {key,error:e.message||"Unable to read source"};}
    }));
    db={};failures={};
    response.forEach(x=>{if(x.error){failures[x.key]=x.error;db[x.key]=[];}else db[x.key]=x.data;});
    // Exclude retained sandbox data from real operating metrics; do not delete test records.
    const sandboxIds=new Set(rows("mxClients").filter(x=>/^MC-SANDBOX-/i.test(String(x.client_code||""))).map(x=>x.id));
    db.mxClients=rows("mxClients").filter(x=>!sandboxIds.has(x.id));
    db.mxInvoices=rows("mxInvoices").filter(x=>!sandboxIds.has(x.client_id)&&!/^MC-TEST-/i.test(String(x.invoice_no||"")));
    buildAlerts();buildActivity();
    renderOverview();renderAlerts();renderAutomation();renderMonitoring();renderCustomers();renderFinance();renderActivity();renderAccess();
    if(active==="customers"){
      const params=new URLSearchParams(location.search);
      const requestedLead=params.get("lead"),requestedTicket=params.get("ticket");
      for(const id of [requestedLead&&"lead-"+requestedLead,requestedTicket&&"ticket-"+requestedTicket]){
        if(!id||!/^((lead|ticket)-)[0-9a-f-]{36}$/i.test(id))continue;
        const focus=document.getElementById(id);
        if(focus){focus.open=true;if(!focus.dataset.focused){focus.dataset.focused="yes";focus.scrollIntoView({block:"center",behavior:"auto"});}}
      }
    }
    checkPublicSites();
    const errorCount=Object.keys(failures).length;
    text("sync-text",errorCount?errorCount+" source(s) unavailable — check Access & Integrations":"Connected sources refreshed. Counts show recorded data, not unverified live-service status.");
    text("last-refresh","Refreshed "+fmtDate(new Date().toISOString()));
    btn.disabled=false;
  }
  async function authorize(){
    if(!client)throw new Error("Secure login could not load. Reload this page.");
    let verified;
    for(let attempt=0;attempt<2;attempt++){
      try{
        const {data,error}=await client.auth.getUser();
        if(error)throw error;
        if(!data?.user)throw Error("Sign in through UMX Access to continue.");
        const {data:{session},error:sessionError}=await client.auth.getSession();
        if(sessionError)throw sessionError;
        if(!session?.access_token||session.user?.id!==data.user.id)throw Error("Your session could not be verified. Sign in again.");
        verified={user:data.user,token:session.access_token};break;
      }catch(err){
        if(attempt===0&&/abort|lock|timeout/i.test(String(err?.message||err)))continue;
        throw err;
      }
    }
    if(!verified)throw Error("Your session could not be verified.");
    const {user,token}=verified;
    const read=async(table,query)=>{
      const response=await fetch(API_URL+"/rest/v1/"+table+"?"+query,{headers:{apikey:PUBLISHABLE_KEY,Authorization:"Bearer "+token,Accept:"application/json"},cache:"no-store"});
      if(!response.ok)throw Error("Owner permissions could not be verified. Sign in again.");
      const data=await response.json();
      if(!Array.isArray(data)||data.length!==1)throw Error("This workspace requires the UMX owner account. Staff and client workspaces are separate.");
      return data[0];
    };
    const id=encodeURIComponent(user.id);
    const p=await read("profiles",'select=id,role,%22Full_Name%22,%22Email%22&id=eq.'+id);
    const m=await read("veil_memberships","select=user_id,role,active&user_id=eq."+id);
    if(p.id!==user.id||m.user_id!==user.id||!["owner","admin"].includes(String(p.role).toLowerCase())||m.role!=="origin"||m.active!==true)throw Error("This workspace requires the UMX owner account. Staff and client workspaces are separate.");
    owner={user,profile:p,member:m};
  }
  async function init() {
    try {
      await initClient();
      await authorize();
      $("gate").hidden=true;$("app").hidden=false;
      text("today",new Date().toLocaleDateString("en-US",{timeZone:"America/Denver",weekday:"long",month:"long",day:"numeric",year:"numeric"}));
      $("ticket-confirmation-return").addEventListener("click",()=>{
        const id=ticketConfirmation?.id;
        ticketConfirmation=null;
        showTab("customers");
        const card=id&&$("ticket-"+id);if(card){card.open=true;card.scrollIntoView({block:"center",behavior:"auto"});}
        loadAll();
      });
      document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{
        showTab(b.dataset.tab);
        const target=b.querySelector("#metric-tickets")?"tickets-list":b.querySelector("#metric-inquiries")?"leads-list":null;
        if(target){requestAnimationFrame(()=>{const section=document.getElementById(target);if(section){section.scrollIntoView({block:"start",behavior:"auto"});}});}
      }));
      $("mobile-nav").addEventListener("click",()=>{
        const isOpen=$("sidebar").classList.toggle("open");
        $("mobile-nav").setAttribute("aria-expanded",isOpen?"true":"false");
      });
      window.addEventListener("hashchange",()=>showTab(location.hash.slice(1)));
      $("refresh").addEventListener("click",loadAll);
      $("signout").addEventListener("click",async()=>{
        await client.auth.signOut();
        location.replace("/login.html");
      });
      showTab(location.hash.slice(1)||"overview");
      await loadAll();
      // Only refresh while the owner's private workspace is open.
      setInterval(()=>{if(!document.hidden && owner && active!=="customers" && active!=="ticket-confirmation")loadAll();},120000);
    }catch(err){
      $("gate").hidden=false;$("app").hidden=true;
      text("gate-message",/abort|lock|timeout/i.test(String(err?.message||err))?"Session verification was interrupted. Sign in again to retry.":err.message||"Unable to verify owner access.");
      const next=window.location.pathname+window.location.search+window.location.hash;
      $("gate-login").href="/login.html?reauth=1&next="+encodeURIComponent(next);
      $("gate-login").hidden=false;
    }
  }
  init();
})();