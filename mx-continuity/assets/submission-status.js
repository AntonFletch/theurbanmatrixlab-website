"use strict";
(() => {
  let receipt;
  try { receipt=JSON.parse(sessionStorage.getItem("mx.confirmed-submission")||"null"); } catch { return; }
  if(!receipt||!Number.isFinite(receipt.at)||receipt.at>Date.now()||Date.now()-receipt.at>30*60*1000)return;
  const support=receipt.kind==="support"&&/^TKT-[A-Z0-9]{10}$/.test(receipt.ref||"");
  const inquiry=receipt.kind==="inquiry"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt.ref||"");
  if(!support&&!inquiry)return;
  const el=id=>document.getElementById(id);
  document.title=(support?"Support request":"Project inquiry")+" successfully sent | MX Continuity";
  el("mark").textContent="✓";
  el("heading").textContent=support?"Support request successfully sent":"Project inquiry successfully sent";
  el("detail").textContent="Your request has been received and recorded securely. No second submission is needed.";
  el("reference").textContent="Tracking reference: "+receipt.ref;el("reference").hidden=false;
  el("next").textContent=support?"Keep this reference for follow-up with the MX Continuity team.":"Keep this reference. The MX Continuity team will follow up using the contact information you provided.";
  if(inquiry&&receipt.qa===true){el("detail").textContent="Your sandbox inquiry has been recorded securely. No real customer order or email was created.";el("next").textContent="QA test only. Keep the reference for owner-side verification.";}
  el("next").hidden=false;
  if(support){el("return").href="app/";el("return").textContent="Return to client portal";}
  el("heading").focus();
})();