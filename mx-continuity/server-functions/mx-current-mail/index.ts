import { withSupabase } from 'npm:@supabase/server@1.9.2';
import { deliverCurrentMail } from './current-mail.mjs';
Deno.serve(withSupabase({auth:'secret'},async(req,ctx)=>{
 if(req.method!=='POST')return Response.json({error:'method_not_allowed'},{status:405});
 try{
 const result=await deliverCurrentMail({admin:ctx.supabaseAdmin,config:{mode:Deno.env.get('MATRIX_EMAIL_MODE')||'disabled',enabled:Deno.env.get('MX_CURRENT_MAIL_ENABLED')==='enabled',apiKey:Deno.env.get('RESEND_API_KEY'),from:Deno.env.get('MATRIX_EMAIL_FROM')}});
 return Response.json(result,{status:result.blocked?503:200,headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'queue_unavailable'},{status:503});}
}));
