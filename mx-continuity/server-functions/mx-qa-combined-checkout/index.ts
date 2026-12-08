import { withSupabase } from 'npm:@supabase/server@1.9.2';
import Stripe from 'npm:stripe@23.0.0';
import { createCombinedQAHandler } from './combined-qa.mjs';
Deno.serve(withSupabase({auth:'user'},async(req,ctx)=>{
 const config={mode:Deno.env.get('MATRIX_BILLING_MODE')||'disabled',apiKey:Deno.env.get('MATRIX_STRIPE_TEST_KEY'),webhookSecret:Deno.env.get('MATRIX_STRIPE_TEST_WEBHOOK_SECRET')};
 if(config.mode!=='test'||!/^(rk|sk)_test_/.test(config.apiKey||''))return Response.json({error:'test_billing_not_configured'},{status:503});
 const stripe=new Stripe(config.apiKey,{apiVersion:'2026-09-30.endive',maxNetworkRetries:0,timeout:15000});
 return createCombinedQAHandler({config,stripe,admin:ctx.supabaseAdmin,verifiedUser:async()=>{
  const token=req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token)throw Error('authentication_required');
  const {data,error}=await ctx.supabaseAdmin.auth.getUser(token);if(error)throw error;return data.user;
 }})(req);
}));
