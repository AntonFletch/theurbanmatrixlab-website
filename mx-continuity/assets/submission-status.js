"use strict";
(() => {
  let receipt;
  try { receipt=JSON.parse(sessionStorage.getItem("mx.confirmed-submission")||"null"); } catch { return; }
  if(!receipt||typeof receipt.ref!=="string"||(receipt.qa!==undefined&&typeof receipt.qa!=="boolean")||!Number.isFinite(receipt.at)||receipt.at>Date.now()||Date.now()-receipt.at>30*60*1000)return;
  const support=receipt.kind==="support"&&/^TKT-[A-Z0-9]{10}$/.test(receipt.ref||"");
  const inquiry=receipt.kind==="inquiry"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(receipt.ref||"");
  if(!support&&!inquiry)return;
  const el=id=>document.getElementById(id);
  const test=receipt.qa===true;
  const heading=test
    ? (support?"Test support ticket recorded":"Test inquiry recorded")
    : (support?"Support request successfully sent":"Project inquiry successfully sent");
  document.title=heading+" | MX Continuity";
  el("mark").textContent="✓";
  el("heading").textContent=heading;
  el("detail").textContent=test
    ? "Sandbox test only. This reference is for verification."
    : "We recorded your request. You don’t need to send it again.";
  el("reference").textContent="Tracking reference: "+receipt.ref;
  el("reference").hidden=false;
  el("next").textContent=test
    ? "Save this reference to check the test record in the owner dashboard."
    : support
      ? "Keep this reference for follow-up with MX Continuity."
      : "Keep this reference. We’ll follow up using the contact information you provided.";
  el("next").hidden=false;
  if(support){el("return").href="app/";el("return").textContent="Return to client portal";}
  el("heading").focus();
})();