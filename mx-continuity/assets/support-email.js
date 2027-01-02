"use strict";
(() => {
  const form=document.getElementById("support-form");
  const button=document.getElementById("email-support-btn");
  const status=document.getElementById("support-status");
  if(!form||!button)return;
  const cfg=window.MX_SUPPORT_CONFIG||{};
  const say=value=>{if(status)status.textContent=value;};
  const qaMode=new URLSearchParams(location.search).get("qa")==="1";
  form.addEventListener("submit",event=>event.preventDefault());
  const endpoint=cfg.supabaseUrl+(qaMode?"/functions/v1/veil-qa-support":"/functions/v1/veil-public-support");
  async function authorization(){
    if(!qaMode)return cfg.publishableKey;
    const {createClient}=await import("https://esm.sh/@supabase/supabase-js@2.118.0");
    const db=createClient(cfg.supabaseUrl,cfg.publishableKey);
    const {data,error}=await db.auth.getSession();
    if(error||!data.session?.access_token)throw new Error("Sign in to the dedicated QA client account first.");
    return data.session.access_token;
  }
  function confirmTicket(code){
    try { sessionStorage.setItem("mx.confirmed-submission",JSON.stringify({kind:"support",ref:code,at:Date.now(),...(qaMode?{qa:true}:{})}));
      location.href="submission-status.html";
    }
    catch { say((qaMode?"QA support ticket recorded: ":"Support ticket recorded: ")+code+". Save this reference; the confirmation page could not open.");return; }
  }
  let requestId=null, busy=false, savedCode=null;
  function preparedEmail(){
    const recipient=cfg.fallbackEmail||"TheUrbanMatrixLab@outlook.com";
    const subject="MX Continuity support — "+form.elements.subject.value.trim().slice(0,100);
    const body=[
      "MX Continuity support request","",
      "Name: "+form.elements.requester_name.value.trim(),
      "Reply email: "+form.elements.requester_email.value.trim(),
      "Priority: "+form.elements.priority.value,
      "Subject: "+form.elements.subject.value.trim(),"",
      "Description:",
      form.elements.description.value.trim(),"",
      "Do not send passwords, secret keys or payment details."
    ].join("\n");
    return "mailto:"+recipient+"?subject="+encodeURIComponent(subject)+"&body="+encodeURIComponent(body);
  }
  const valid=()=>{if(!form.reportValidity())return false;
    if(!form.elements.privacy_ack.checked){say("Privacy acknowledgment is required.");return false;}
    return true;};
  form.addEventListener("input",()=>{if(savedCode){
    savedCode=null;requestId=null;button.textContent="Submit support request";
    say("Review the details and submit a new support ticket.");}});
  if(!(qaMode ? cfg.qaEnabled===true : cfg.enabled===true)||location.origin!==cfg.allowedOrigin||typeof cfg.turnstileSiteKey!=="string"||cfg.turnstileSiteKey.length<10){
    button.textContent="Prepare support email";
    button.disabled=false;
    button.addEventListener("click",()=>{if(valid())window.location.href=preparedEmail();});
    say("Online ticketing is paused. This form opens a draft in your email app. Send it there and keep a copy. No ticket or tracking number is created.");
    return;
  }
  button.textContent="Submit support request";
  const intro=document.getElementById("support-intro");
  if(intro)intro.textContent="Describe the issue and submit a tracked support ticket.";
  say("Loading security check…");
  button.disabled=true;
  const challenge=document.createElement("div");challenge.className="field";challenge.setAttribute("aria-label","Support ticket security verification");
  form.insertBefore(challenge,button);
  let widgetId=null;
  const script=document.createElement("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";script.async=true;
  script.onerror=()=>say("Security check could not load. Use the support email instead.");
  script.onload=()=>{if(typeof window.turnstile?.render!=="function"){say("Security check unavailable. Use the support email instead.");return;}try{widgetId=window.turnstile.render(challenge,{sitekey:cfg.turnstileSiteKey,action:"matrix_support",theme:"dark"});button.disabled=false;say("Complete the security check before submitting a ticket.");}catch{say("Security check could not start. Use the support email instead.");}};
  document.head.appendChild(script);
  button.addEventListener("click",async()=>{
    if(busy)return;
    if(savedCode){say("Support ticket "+savedCode+" is already recorded. Edit the form to submit a new issue.");return;}
    if(!valid())return;
    const turnstileToken=widgetId===null?"":(window.turnstile?.getResponse?.(widgetId)||"");
    if(!turnstileToken){say("Complete the security check before submitting.");return;}
    if(!requestId)requestId=crypto.randomUUID();
    const payload={
      request_id:requestId,
      requester_name:form.elements.requester_name.value.trim(),
      requester_email:form.elements.requester_email.value.trim(),
      subject:form.elements.subject.value.trim(),
      priority:form.elements.priority.value,
      description:form.elements.description.value.trim(),
      privacy_ack:true,
      company_website:form.elements.company_website.value,
      turnstileToken
    };
    busy=true;button.disabled=true;say("Recording your support request…");
    try{
      const token=await authorization();
      const response=await fetch(endpoint,{method:"POST",mode:"cors",credentials:"omit",cache:"no-store",
        headers:{"Content-Type":"application/json","apikey":cfg.publishableKey,
                 "Authorization":"Bearer "+token},
        body:JSON.stringify(payload)});
      const result=await response.json().catch(()=>({}));
      if(!response.ok||result.ok!==true||typeof result.ticket_code!=="string"||!/^TKT-[A-Z0-9]{10}$/.test(result.ticket_code||""))
        throw new Error(response.status===429?"Too many requests. Try again later.":result.error==="prelaunch"?"Online support is not yet open.":result.error==="bot_check_failed"?"Security verification failed. Please try again.":qaMode&&/^[a-z_]{1,64}$/.test(result.error||"")?"QA submission not confirmed ("+result.error+").":"The ticket could not be confirmed.");
      savedCode=result.ticket_code;
      button.textContent="Ticket recorded";
      say(qaMode?"QA support ticket recorded: "+savedCode+". Test only.":"Support ticket recorded: "+savedCode+". Keep this reference. The MX Continuity team can view it in the secure owner dashboard.");
      confirmTicket(savedCode);
    }catch(err){
      if(widgetId!==null)window.turnstile?.reset?.(widgetId);
      say((err.message||"Submission failed")+" No ticket has been confirmed; retry or email "+(cfg.fallbackEmail||"support")+".");
    }finally{busy=false;button.disabled=false;}
  });
})();