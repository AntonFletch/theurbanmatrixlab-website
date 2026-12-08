const OWNER='theurbanmatrixlab@outlook.com';
const email=v=>typeof v==='string'&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v);
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function renderCurrentMail(j,from){
 if(!uuid(j?.id)||!uuid(j?.lease_token)||j.owner_email!==OWNER)throw Error('invalid_mail_job');
 const common={from,reply_to:OWNER};
 if(j.kind==='receipt'){
  if(!email(j.email)||/@example\.(invalid|com)$/i.test(j.email)||/^qa-/i.test(j.email))throw Error('invalid_recipient');
  return {...common,to:[j.email],subject:'MX Continuity — inquiry received',text:'We received your website inquiry. This is an acknowledgment only, not a project acceptance, invoice, or payment authorization.\n\nReference: '+j.id+'\n\nMX Continuity'};
 }
 if(j.kind==='project'||j.kind==='support')return {...common,to:[OWNER],subject:j.kind==='project'?'MX Continuity — new inquiry':'MX Continuity — support request',text:'A new request is available in your secure Master Command Center.\n\nReference: '+j.id};
 throw Error('invalid_mail_kind');
}
export async function deliverCurrentMail({admin,config,fetcher=fetch}){
 const sender=typeof config.from==='string'?(config.from.match(/<([^<>]+)>$/)?.[1]||config.from):'';
 if(config.mode!=='live'||config.enabled!==true||!/^re_/.test(config.apiKey||'')||!email(sender)||/[\r\n]/.test(config.from))return {blocked:true,reason:'current_mail_not_configured'};
 const result={provider_accepted:0,review_required:0};
 for(const kind of ['receipt','project','support']){
  const {data:j,error}=await admin.rpc('mx_claim_current_mail',{p_kind:kind});
  if(error)throw Error('queue_unavailable');if(!j)continue;
  let accepted=false,pid=null,err='provider_review_required';
  try{
   if(j.kind!==kind)throw Error('kind_mismatch');
   const envelope=renderCurrentMail(j,config.from);
   const r=await fetcher('https://api.resend.com/emails',{method:'POST',credentials:'omit',redirect:'error',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json','Idempotency-Key':'mxc-current-v1/'+kind+'/'+j.id},body:JSON.stringify(envelope),signal:AbortSignal.timeout(15000)});
   const d=await r.json().catch(()=>null);
   accepted=r.ok&&typeof d?.id==='string'&&d.id.length>0&&d.id.length<=200;pid=accepted?d.id:null;
  }catch{}
  const finished=await admin.rpc('mx_finish_current_mail',{p_kind:kind,p_id:j.id,p_lease:j.lease_token,p_accepted:accepted,p_provider_id:pid,p_error:err});
  if(accepted&&!finished.error&&finished.data===true)result.provider_accepted++;else result.review_required++;
 }
 return result;
}
