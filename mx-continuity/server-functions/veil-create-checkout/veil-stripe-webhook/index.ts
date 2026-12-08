import { withSupabase } from 'npm:@supabase/server@1.9.2';
import Stripe from 'npm:stripe@23.0.0';
import { createWebhookHandler } from '../_shared/billing.mjs';

// Public transport is intentional: Stripe authenticates each raw request with its signature.
Deno.serve(withSupabase({ auth:'none' },async (req,ctx) => {
  const config={ mode:Deno.env.get('MATRIX_BILLING_MODE') || 'disabled',webhookSecret:Deno.env.get('MATRIX_STRIPE_TEST_WEBHOOK_SECRET') };
  const apiKey=Deno.env.get('MATRIX_STRIPE_TEST_KEY');
  if (!/^(rk|sk)_test_/.test(apiKey || '')) return Response.json({ error:'test_webhook_not_configured' },{ status:503 });
  const stripe=new Stripe(apiKey,{ apiVersion:'2026-09-30.endive' });
  return createWebhookHandler({ config,admin:ctx.supabaseAdmin,verifyEvent:(raw,signature,secret) =>
    stripe.webhooks.constructEventAsync(raw,signature,secret,300,Stripe.createSubtleCryptoProvider()) })(req);
}));
