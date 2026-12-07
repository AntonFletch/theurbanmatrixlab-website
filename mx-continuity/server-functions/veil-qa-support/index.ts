import { withSupabase } from "npm:@supabase/server@1.9.2";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPROVED_ORIGIN="https://theurbanmatrixlab.com";
const CORS={"Cache-Control":"no-store","Vary":"Origin","Access-Control-Allow-Origin":APPROVED_ORIGIN,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function clean(v:unknown,n:number){return typeof v==="string"?v.trim().slice(0,n):""}
function reply(body:unknown,status=200){return Response.json(body,{status,headers:CORS})}
async function digest(v:string){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));return Array.from(new Uint8Array(d)).map(b=>b.toString(16).padStart(2,"0")).join("")}
async function verifyTurnstile(token:string,ip?:string|null){
  const secret=Deno.env.get("TURNSTILE_SECRET_KEY");
  if(!secret)return{ok:false,reason:"bot_protection_not_configured"};
  const b=new URLSearchParams({secret,response:token});if(ip)b.set("remoteip",ip);
  const r=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:b});
  const x=await r.json().catch(()=>({}));
  const host=new URL(APPROVED_ORIGIN).hostname;const ok=x?.success===true && x?.hostname===host && x?.action==="matrix_support";return{ok,reason:ok?null:"bot_check_failed"};
}
Deno.serve(withSupabase({auth:"user"},async(req,ctx)=>{
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
  const token=req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token)return reply({error:"qa_sign_in_required"},401);
  const {data:auth,error:authError}=await ctx.supabaseAdmin.auth.getUser(token);
  const user=auth?.user;
  if(authError||user?.id!=="911c5136-591f-4493-b6c5-9a1d37d25a13"||user?.email!=="qa-client-02@example.com"){console.warn("qa_support: identity rejected");return reply({error:"qa_identity_rejected"},403);}
  const{data:business,error:businessError}=await ctx.supabaseAdmin.from("veil_businesses").select("status").eq("public_label","MX Continuity").maybeSingle();
  if(businessError||!business||business.status!=="prelaunch"){console.warn("qa_support: business gate rejected");return reply({error:"qa_closed"},403);}
  const qaClient="d28e886d-8367-4127-8e63-936f1affe316";
  const {data:membership,error:membershipError}=await ctx.supabaseAdmin.from("veil_client_users").select("client_id").eq("user_id",user.id).eq("client_id",qaClient).eq("active",true).maybeSingle();
  if(membershipError||!membership){console.warn("qa_support: membership rejected");return reply({error:"qa_membership_rejected"},403);}
  const origin=APPROVED_ORIGIN;
  if(!origin?.startsWith("https://")||req.headers.get("origin")!==origin){console.warn("qa_support: origin rejected");return reply({error:"origin_not_allowed"},403);}
  const ip=(req.headers.get("cf-connecting-ip")||req.headers.get("x-forwarded-for")?.split(",")[0]||"unknown").trim();
  const{data:allowed,error:limitError}=await ctx.supabaseAdmin.rpc("veil_rate_limit_take",{p_route:"public_support",p_key_hash:await digest(ip),p_max_hits:12});
  if(limitError)return reply({error:"rate_limit_check_failed"},503);
  if(!allowed)return reply({error:"rate_limited"},429);
  if(Number(req.headers.get("content-length")||0)>18000)return reply({error:"request_too_large"},413);
  const body=await req.json().catch(()=>({}));
  const requestId=clean(body?.request_id,64);
  if(!UUID.test(requestId)){console.warn("qa_support: invalid request reference");return reply({error:"invalid_request"},400);}
  // This endpoint is accessible only to the verified, allowlisted QA identity and client.
  // Derive the test email and QA label on the server, not from browser autofill.
  if(body?.privacy_ack!==true){console.warn("qa_support: privacy acknowledgment missing");return reply({error:"privacy_required"},400);}
  const subject=clean(body?.subject,220);
  const description=clean(body?.description,8000);
  if(!subject||!description){console.warn("qa_support: required text missing");return reply({error:"invalid_request"},400);}
  const qaSubject=/^QA TEST\b/i.test(subject)?subject:"QA TEST — "+subject;
  const bot=await verifyTurnstile(clean(body?.turnstileToken,3000),ip);
  if(!bot.ok){console.warn("qa_support: "+bot.reason);return reply({error:bot.reason},503);}
  const priorityRaw=clean(body?.priority,20).toLowerCase();
  const priority=["critical","urgent","normal"].includes(priorityRaw)?priorityRaw:"normal";
  const ticketCode="TKT-"+crypto.randomUUID().replaceAll("-","").slice(0,10).toUpperCase();
  const payload={client_id:qaClient,request_id:requestId,ticket_code:ticketCode,requester_name:clean(body?.requester_name,160)||"MX Continuity QA",requester_email:user.email,priority,subject:qaSubject,description,status:"open",source:"public_web",category:"support"};
  if(!payload.requester_name||!payload.requester_email.includes("@")||!payload.subject||!payload.description)return reply({error:"invalid_request"},400);
  const{data:previous,error:lookupError}=await ctx.supabaseAdmin.from("veil_support_tickets").select("ticket_code").eq("request_id",requestId).eq("client_id",qaClient).maybeSingle();
  if(lookupError)return reply({error:"support_unavailable"},503);
  if(previous)return reply({ok:true,ticket_code:previous.ticket_code,replayed:true},200);
  const{data,error}=await ctx.supabaseAdmin.from("veil_support_tickets").insert(payload).select("id,ticket_code").single();
  if(error){
    if(error.code==="23505"){
      const{data:prior}=await ctx.supabaseAdmin.from("veil_support_tickets").select("ticket_code").eq("request_id",requestId).eq("client_id",qaClient).maybeSingle();
      if(prior)return reply({ok:true,ticket_code:prior.ticket_code,replayed:true},200);
    }
    console.warn("qa_support: insert failed",error.code);return reply({error:"support_failed"},503);
  }
  await ctx.supabaseAdmin.from("veil_audit_events").insert({action:"qa_support_ticket_created",object_type:"support_ticket",object_ref:data.id,detail:{priority}});
  return reply({ok:true,ticket_code:data.ticket_code},201);
}));