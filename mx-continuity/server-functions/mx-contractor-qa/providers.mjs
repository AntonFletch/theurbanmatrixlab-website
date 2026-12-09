// Server-only QA transports. Do not import from a browser bundle.
// Production booking, customer outreach, and public access deliberately excluded.
const fail=code=>{throw new Error(code)};
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)&&Number.isFinite(Date.parse(s));
const clean=s=>typeof s==='string'&&s.length>0&&!/[\r\n]/.test(s);
const fixedQuestions={estimate:'How do I request an estimate?',area:'What areas are served?',appointment:'Can I request an appointment?',care:'How does website care work?'};
const knowledge='MX Continuity offers website creation and optional monthly care. This contractor demonstration is fictional. It does not serve a geographic area, issue estimates, guarantee availability, confirm appointments, or send customer messages. A staff member must confirm any actual booking. Do not invent facts, prices, availability, or commitments.';
export function makeProviders(config,fetcher=fetch){
 const requireQA=()=>{if(config.mode!=='qa'||config.enabled!==true)fail('qa_disabled')};
 const secret=(x)=>{if(!clean(x))fail('provider_not_configured');return x};
 const send=async(url,headers,body)=>{
  let r;try{r=await fetcher(url,{method:'POST',headers,body,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)})}catch{fail('provider_outcome_unknown')}
  if(!r.ok)fail('provider_rejected');
  try{return await r.json()}catch{fail('provider_outcome_unknown')}
 };
 async function receptionist(question){
  requireQA();if(!Object.hasOwn(fixedQuestions,question))fail('invalid_question');
  const token=secret(config.openaiKey),model=secret(config.openaiModel);
  const data=await send('https://api.openai.com/v1/responses',{Authorization:'Bearer '+token,'Content-Type':'application/json'},JSON.stringify({model,instructions:knowledge,input:fixedQuestions[question],store:false,max_output_tokens:200}));
  const text=data.output?.flatMap(x=>x.type==='message'?x.content||[]:[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n');
  if(typeof text!=='string'||!text.trim()||data.status!=='completed')fail('ai_response_incomplete');
  return {answer:text.slice(0,1800),source:'AI-generated QA answer',bookingConfirmed:false};
 }
 async function availability(start,end){
  requireQA();if(!validDate(start)||!validDate(end)||Date.parse(end)<=Date.parse(start)||Date.parse(end)-Date.parse(start)>7*86400000)fail('invalid_window');
  const id=secret(config.calendarId),token=secret(config.googleAccessToken);
  const data=await send('https://www.googleapis.com/calendar/v3/freeBusy',{Authorization:'Bearer '+token,'Content-Type':'application/json'},JSON.stringify({timeMin:start,timeMax:end,timeZone:'America/Denver',items:[{id}]}));
  const c=data.calendars?.[id];if(!c||c.errors?.length||!Array.isArray(c.busy)||!c.busy.every(x=>validDate(x.start)&&validDate(x.end)&&Date.parse(x.end)>Date.parse(x.start)))fail('calendar_unavailable');
  return {busy:c.busy.map(x=>({start:x.start,end:x.end})),bookingConfirmed:false};
 }
 // Only a server-authorized job may call these methods. Fixed owner QA destinations.
 // The caller must lease/dedupe a durable job BEFORE calling, and reconcile ambiguous
 // provider outcomes; never retry an SMS automatically after an uncertain send.
 function jobGuard(job,channel){
  requireQA();if(job?.channel!==channel||job.status!=='sending'||job.consent!==true||job.qa!==true||job.cancelled!==false||!/^[-a-z0-9]{16,80}$/i.test(job.id||''))fail('invalid_job');
 }
 async function email(job){
  jobGuard(job,'email');const to=secret(config.qaEmail),from=secret(config.emailFrom),key=secret(config.resendKey);
  if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)||job.destination!==to)fail('destination_not_allowed');
  const data=await send('https://api.resend.com/emails',{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'mx-contractor-qa/'+job.id},JSON.stringify({from,to:[to],subject:'MX Continuity — QA delivery test',text:'Internal QA only. This is not a real booking, estimate or customer message.'}));
  if(!clean(data.id))fail('provider_outcome_unknown');return {status:'provider_accepted',providerId:data.id};
 }
 async function sms(job){
  jobGuard(job,'sms');if(config.smsApproved!==true)fail('sms_not_approved');
  const to=secret(config.qaPhone),sid=secret(config.twilioSid),token=secret(config.twilioToken),service=secret(config.twilioMessagingService);
  if(!/^\+[1-9]\d{7,14}$/.test(to)||job.destination!==to||!/^AC[a-f0-9]{32}$/i.test(sid)||!/^MG[a-f0-9]{32}$/i.test(service))fail('destination_or_sender_invalid');
  const body=new URLSearchParams({To:to,MessagingServiceSid:service,Body:'MX Continuity: internal QA delivery test only. Reply STOP to opt out.'});
  const data=await send('https://api.twilio.com/2010-04-01/Accounts/'+sid+'/Messages.json',{Authorization:'Basic '+btoa(sid+':'+token),'Content-Type':'application/x-www-form-urlencoded'},body.toString());
  if(!/^SM[a-f0-9]{32}$/i.test(data.sid||'')||!['accepted','queued','sending','sent'].includes(data.status))fail('provider_outcome_unknown');
  return {status:'provider_accepted',providerId:data.sid};
 }
 return {receptionist,availability,email,sms};
}
