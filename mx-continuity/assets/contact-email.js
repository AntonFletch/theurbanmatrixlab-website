"use strict";
(() => {
  const form = document.getElementById("inquiry-form");
  const button = document.getElementById("email-inquiry-btn");
  const status = document.getElementById("form-status");
  if (!form || !button) return;

  // Fail closed: the live form must follow the separate prelaunch configuration.
  // The project and origin checks prevent this switch from routing another site
  // or a misconfigured preview into MX Continuity's production inquiry endpoint.
  const config = window.MX_INTAKE_CONFIG;
  const expectedSupabaseOrigin = "https://xdaxbueyftyljsrhabpx.supabase.co";
  let supabaseBase = "";
  try {
    const parsed = new URL(config?.supabaseUrl || "");
    if (parsed.protocol === "https:" && parsed.origin === expectedSupabaseOrigin) {
      supabaseBase = parsed.origin;
    }
  } catch {}
  const qaMode=new URLSearchParams(location.search).get("qa")==="1";
  const intakeReady =
    (config?.enabled === true || qaMode) &&
    config.allowedOrigin === location.origin &&
    supabaseBase === expectedSupabaseOrigin &&
    typeof config.publishableKey === "string" &&
    config.publishableKey.startsWith("sb_publishable_") &&
    typeof config.turnstileSiteKey === "string" &&
    config.turnstileSiteKey.length > 10;

  const notify = message => { if (status) status.textContent = message; };

  // Honor package links even while inquiry submissions are paused.
  const params = new URLSearchParams(location.search);
  const requested = (params.get("package") || "").toLowerCase();
  const select = form.elements.package;
  const packageOptions = {
    basic: "Basic — $89 setup",
    business: "Business — $199 setup",
    continuity: "Continuity — $400 setup"
  };
  if (Object.hasOwn(packageOptions,requested)) {
    const option = [...select.options].find(x => x.value === packageOptions[requested]);
    if (option) select.value = option.value;
  }
  // Add-on interests are informational, never a checkout or a binding quote.
  // The existing protected project_details record is the canonical intake transport.
  const addonCatalog = Object.freeze({"website-graphics-trio":"Website Graphics Trio — $99","brand-starter-kit":"Brand Starter Kit — $349","motion-logo":"Motion Logo — $109","short-promo-video":"Short Promo Video — $149","three-social-clips":"Three Social Clips — $299","domain-connection":"Domain Connection — $39 setup","business-email-setup":"Business Email Setup — $59 setup","booking-integration":"Booking Integration — $99","secure-intake-form":"Secure Intake Form — From $99","payment-integration":"Payment Integration — From $149","analytics-setup":"Analytics Setup — $99","business-launch-setup":"Business Launch Setup — $179","brand-visual-kit":"Brand & Visual Kit — $429","brand-in-motion":"Brand in Motion — $519","promo-content-kit":"Promo Content Kit — $429","lead-capture-booking":"Lead Capture & Booking — $179","lead-to-payment-setup":"Lead-to-Payment Setup — $329","monthly-add-on-check-in":"Monthly Add-on Check-In — $15/month per website","custom-add-on":"Custom Add-On — Quoted"});
  const addonBoxes = [...form.querySelectorAll('input[name="addon_interest"]')];
  const addonCount = document.getElementById("addon-count");
  const selectedAddons = () => Object.keys(addonCatalog).filter(id => addonBoxes.some(box => box.checked && box.value === id));
  function combinedDetails() {
    const selected = selectedAddons();
    const text = form.elements.description.value.trim();
    if (!selected.length) return text;
    return "Requested add-ons (inquiry only; final quote required):\n" + selected.map(id => "• " + addonCatalog[id]).join("\n") + (text ? "\n\nAdditional project details:\n" + text : "");
  }
  function updateAddonState() {
    const selected=selectedAddons();
    if(addonCount)addonCount.textContent=selected.length+" add-on"+(selected.length===1?"":"s")+" selected";
    form.elements.description.required=selected.length===0;
    form.elements.description.setCustomValidity(combinedDetails().length>3000?"Your selected add-ons and project details must fit within 3,000 characters combined. Please shorten your additional details.":"");
  }
  form.addEventListener("input", updateAddonState);
  updateAddonState();
  if (!intakeReady) {
    button.disabled = true;
    button.textContent = "Online inquiries paused";
    notify("Online inquiry intake is paused. Nothing is submitted or saved through this form right now. Please use the business email listed on this page.");
    return;
  }

  const API = supabaseBase + (qaMode ? "/functions/v1/mx-qa-inquiry" : "/functions/v1/mx-project-inquiry");
  const PUBLIC_KEY = config.publishableKey;
  if(qaMode){
    form.elements.contact_name.value="MX Continuity QA";form.elements.contact_name.readOnly=true;
    form.elements.email.value="qa-client-02@example.com";form.elements.email.readOnly=true;
    form.elements.business_name.value="SANDBOX QA ONLY — MX Continuity";form.elements.business_name.readOnly=true;
    form.elements.description.value="Controlled project inquiry test. No real customer order or charge.";
  }
  async function authorization(){
    if(!qaMode)return PUBLIC_KEY;
    const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.118.0");
    const db=createClient(supabaseBase,PUBLIC_KEY);
    const {data,error}=await db.auth.getSession();
    if(error||!data.session?.access_token||data.session.user?.id!=="911c5136-591f-4493-b6c5-9a1d37d25a13")throw Error("Sign in to the dedicated QA customer account first, in this same browser.");
    return data.session.access_token;
  }
  // The prelaunch-disabled page never loads Turnstile or accepts submissions.
  // Once explicitly activated, require a solved widget and server validation.
  button.disabled = true;
  button.textContent = "Loading security check";
  const challengeBox = document.createElement("div");
  challengeBox.className = "field";
  challengeBox.setAttribute("aria-label", "Project inquiry security verification");
  form.insertBefore(challengeBox, button);
  let widgetId = null;
  const challengeScript = document.createElement("script");
  challengeScript.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  challengeScript.async = true;
  challengeScript.onerror = () => notify("The security check could not load. Please use the business email listed on this page.");
  challengeScript.onload = () => {
    if (typeof window.turnstile?.render !== "function") {
      notify("The security check is unavailable. Please try again later.");
      return;
    }
    try {
      widgetId = window.turnstile.render(challengeBox, {
        sitekey: config.turnstileSiteKey,
        action: "mx_project_inquiry",
        theme: "dark"
      });
      button.disabled = false;
      button.textContent = "Submit project inquiry";
      notify(qaMode?"QA TEST ONLY — complete the security check. No real customer order or email will be created.":"Complete the security check before submitting your inquiry.");
    } catch {
      notify("Unable to initialize the security check. Please try again later.");
    }
  };
  document.head.appendChild(challengeScript);
  let requestId = null;
  let pending = false;
  let completed = false;

  form.addEventListener("input", () => {
    if (completed) {
      completed = false;
      requestId = null;
      button.textContent = "Submit project inquiry";
      notify("Review your details and submit to the secure inquiry records.");
    }
  });

  button.addEventListener("click", async () => {
    if (pending) return;
    if (completed) {
      notify("This inquiry has already been received. Edit the form to submit a new request.");
      return;
    }
    updateAddonState();
    if (!form.reportValidity()) return;
    if (!form.elements.contact_consent.checked) {
      notify("Please acknowledge the Privacy Policy before submitting.");
      return;
    }
    const name = form.elements.contact_name.value.trim();
    const email = form.elements.email.value.trim();
    const business = form.elements.business_name.value.trim();
    const plan = form.elements.package.value.trim();
    const details = combinedDetails();
    const turnstileToken = widgetId === null ? "" : (window.turnstile?.getResponse?.(widgetId) || "");
    if (!turnstileToken) {
      notify("Complete the security check before submitting.");
      return;
    }
    if (!requestId) requestId = crypto.randomUUID();
    const payload = {
      request_id: requestId,
      contact_name: name,
      contact_email: email,
      business_name: business,
      package_interest: plan,
      project_details: details,
      company_website: form.elements.company_website.value,
      contact_consent: true,
      consent_version: "contact-v1",
      turnstile_token: turnstileToken
    };

    pending = true;
    button.disabled = true;
    notify("Saving your project inquiry securely…");
    try {
      const authToken=await authorization();
      const response = await fetch(API, {
        method: "POST",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "apikey": PUBLIC_KEY,
          "Authorization": "Bearer " + authToken
        },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true ||
          typeof result.inquiry_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result.inquiry_id || "")) {
        throw new Error(response.status === 429 ? "Too many requests; try again later." : qaMode && /^[a-z_]{1,64}$/.test(result.error||"") ? "QA inquiry not confirmed ("+result.error+")." :
          "The system could not confirm saving your inquiry. Nothing has been marked as received.");
      }
      completed = true;
      button.textContent = "Inquiry received";
      notify(qaMode ? "QA inquiry recorded. Test only. Reference: " + result.inquiry_id : "Inquiry received and saved securely. Reference: " +
        result.inquiry_id + ". No email app or second send is needed. " +
        "The MX Continuity team will reply to the email you provided.");
      try {
        sessionStorage.setItem("mx.confirmed-submission",JSON.stringify({kind:"inquiry",ref:result.inquiry_id,at:Date.now(),...(qaMode?{qa:true}:{})}));
        location.href="submission-status.html";
      } catch { /* Keep the confirmed reference visible if storage is unavailable. */ }
    } catch (error) {
      if (widgetId !== null) window.turnstile?.reset?.(widgetId);
      notify(error.message || "Submission was not confirmed. Try again; we will not create duplicate records for retries.");
    } finally {
      pending = false;
      button.disabled = false;
    }
  });
})();
