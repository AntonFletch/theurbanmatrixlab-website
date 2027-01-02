/* Add-ons only — no submission, checkout, data collection or external requests. */
"use strict";
(() => {
  const info = {
  "website-graphics-trio": [
    "Website Graphics Trio — $99",
    "Three matching web-ready graphics coordinated to your brand, with one consolidated revision. Dimensions, placement and delivery formats are confirmed in the written order."
  ],
  "brand-starter-kit": [
    "Brand Starter Kit — $349",
    "A primary and simple alternate logo, brand colors, font names, favicon and web/social exports. Includes two revision rounds. Paid font licenses, trademark searches and separately licensed assets are not included."
  ],
  "motion-logo": [
    "Motion Logo — $109",
    "A short logo animation using your approved logo, in one agreed format, with one revision. Music and separately licensed assets are excluded."
  ],
  "short-promo-video": [
    "Short Promo Video — $149",
    "A 20–30 second promotional edit from footage or images you provide, with captions, one format and one revision. Filming and voiceover are not included; available on request and quoted separately."
  ],
  "three-social-clips": [
    "Three Social Clips — $299",
    "Three edited clips up to 30 seconds each from your footage, in one social format, with captions and one revision per clip. Filming and voiceover are not included; available on request and quoted separately."
  ],
  "domain-connection": [
    "Domain Connection — $39 setup",
    "Connect one customer-owned domain to your website, configure DNS and HTTPS and check the main and www addresses. Registration and renewal are paid separately by you. The displayed registration example is illustrative; confirm the current registrar fee before approval."
  ],
  "business-email-setup": [
    "Business Email Setup — $59 setup",
    "Set up one customer-owned business mailbox and connect the domain. Provider licensing and renewals are paid separately; example prices are not guaranteed. Delivery to every recipient cannot be guaranteed."
  ],
  "booking-integration": [
    "Booking Integration — $99",
    "Connect and test one booking provider and one booking flow in your own account. Provider subscriptions and usage charges are separate."
  ],
  "secure-intake-form": [
    "Secure Intake Form — From $99",
    "One structured inquiry form with agreed fields, spam protection and owner alert. Confirm the fixed scope, privacy instructions and acceptance tests before work. Required hosting and provider fees are separate; activation requires written approval. No legal-compliance or complete-security guarantee is included."
  ],
  "payment-integration": [
    "Payment Integration — From $149",
    "One payment link or simple product flow in your own payment-provider account. Processing fees are separate. Sandbox testing and separate written live-release approval are required."
  ],
  "analytics-setup": [
    "Analytics Setup — $99",
    "Connect customer-owned Analytics and Search Console accounts. Confirm access, tracking scope and applicable privacy or consent requirements before activation. No marketing campaign or guarantee of traffic, leads, ranking or indexing is included."
  ],
  "business-launch-setup": [
    "Business Launch Setup — $179",
    "Domain Connection, Business Email Setup and Analytics Setup. Save $18 versus $197 in individual MX service fees. Example provider charges: $11.17 domain registration and $84 annual mailbox license; actual fees confirmed separately."
  ],
  "brand-visual-kit": [
    "Brand & Visual Kit — $429",
    "Brand Starter Kit plus Website Graphics Trio. Save $19 versus $448 individually. Includes the agreed logo, brand files and graphics with the underlying revision allowances."
  ],
  "brand-in-motion": [
    "Brand in Motion — $519",
    "Brand & Visual Kit plus Motion Logo. Save $19 compared with buying the $429 kit and $109 Motion Logo separately. Deliverable formats and revisions follow the included services."
  ],
  "promo-content-kit": [
    "Promo Content Kit — $429",
    "One 20–30 second promotional video plus three social clips up to 30 seconds each, edited from footage or images you provide. Captions, basic trimming, one social format. One revision for the promo and one per clip. Save $19 versus $448 individually. Filming and voiceover are not included; available on request and quoted separately."
  ],
  "lead-capture-booking": [
    "Lead Capture & Booking — $179",
    "Secure Intake Form and Booking Integration at the listed starting scope. Save $19 versus $198 starting individual fees. Provider and hosting costs are separate; agree exact scope before work."
  ],
  "lead-to-payment-setup": [
    "Lead-to-Payment Setup — $329",
    "Secure Intake Form, Booking Integration and Payment Integration at the listed starting scope. Save $18 versus $347 starting individual fees. Customer-owned accounts, provider fees, sandbox testing and separate live release apply."
  ],
  "monthly-add-on-check-in": [
    "Monthly Add-on Check-In — $15/month per website",
    "Optional and separately authorized for each website. One check at the start of each month, up to 15 minutes of minor fixes when a supported update affects the original setup. Not 24/7 monitoring; larger changes quoted first. Unused time does not roll over; this is separate from website care."
  ],
  "custom-add-on": [
    "Custom Add-On — Quoted",
    "Tell us the desired scope. We confirm deliverables, rights, timelines, service fees and provider costs before written approval. Filming, voiceover, online stores, customer portals, logins, database-backed work and custom automation require written scope and quote. No external purchase or live feature is authorized by browsing this page."
  ]
};
  const dialog = document.querySelector("#addon-dialog");
  const request = document.querySelector("#request");
  const menu = document.querySelector(".menu-toggle");
  const nav = document.querySelector("#nav-links");
  const previous = new WeakMap();
  function show(d, trigger) {
    if (d.open) return;
    previous.set(d, trigger);
    d.showModal();
    d.querySelector("[data-close]").focus();
  }
  function restoreFocus(d) {
    const trigger = previous.get(d);
    previous.delete(d);
    trigger?.focus();
  }
  function closeDialog(d) {
    if (!d.open) return;
    d.close();
    restoreFocus(d);
  }
  for (const d of [dialog, request]) {
    d.querySelector("[data-close]").addEventListener("click", () => closeDialog(d));
    d.addEventListener("cancel", e => { e.preventDefault(); closeDialog(d); });
    // A queued native close event must never clear a newly opened dialog's trigger.
    d.addEventListener("close", () => { if (!d.open) restoreFocus(d); });
    d.addEventListener("click", e => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog(d);
    });
  }
  document.querySelectorAll("[data-help]").forEach(button => button.addEventListener("click", () => {
    const record = info[button.dataset.help];
    if (!record) return;
    document.querySelector("#addon-dialog-title").textContent = record[0];
    document.querySelector("#addon-dialog-text").textContent = record[1];
    show(dialog, button);
  }));
  function setMenu(open) { nav.classList.toggle("open", open); menu.setAttribute("aria-expanded", String(open)); }
  menu.addEventListener("click", () => setMenu(!nav.classList.contains("open")));
  nav.addEventListener("click", e => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !dialog.open && !request.open && nav.classList.contains("open")) { setMenu(false); menu.focus(); } });
  matchMedia("(min-width:801px)").addEventListener("change", e => { if (e.matches) setMenu(false); });
  document.querySelectorAll('a[href="#request"]').forEach(a => a.addEventListener("click", e => {
    e.preventDefault();
    const target = a.closest("nav") && getComputedStyle(menu).display !== "none" ? menu : a;
    show(request, target);
  }));
})();