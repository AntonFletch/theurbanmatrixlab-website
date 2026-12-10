-- Existing authenticated synthetic-order readback; no billing activation.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.mx_qa_my_orders()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_customer_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.veil_clients c JOIN public.veil_client_users u ON u.client_id=c.id WHERE c.client_code='QA-MXC-20261207-PORTAL' AND c.business_name LIKE 'SANDBOX QA ONLY%' AND u.user_id=auth.uid() AND u.active) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_customer_required'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',o.id,'scope_reference',o.scope_reference,'terms_version',o.terms_version,'manifest',o.manifest,'setup_due_cents',o.setup_due_cents,'accepted',o.accepted_at IS NOT NULL,'invoice_id',o.invoice_id,'invoice_status',i.status,'recurring_checkout_status',coalesce((SELECT CASE
 WHEN a.session_id IS NULL THEN 'pending'
 WHEN (SELECT count(DISTINCT e.subscription_id) FROM app_private.mx_stripe_qa_subscription_events e WHERE e.qa_reference=a.qa_reference AND e.receipt->>'customer_id'=a.customer_id)>1 THEN 'review'
 WHEN EXISTS(SELECT 1 FROM app_private.mx_stripe_qa_subscription_events e WHERE e.qa_reference=a.qa_reference AND e.receipt->>'customer_id'=a.customer_id AND e.event_type='customer.subscription.deleted' AND e.event_status='canceled') THEN 'canceled'
 WHEN EXISTS(SELECT 1 FROM app_private.mx_stripe_qa_subscription_events e JOIN app_private.mx_stripe_qa_subscription_events v ON v.qa_reference=e.qa_reference AND v.subscription_id=e.subscription_id WHERE e.qa_reference=a.qa_reference AND e.receipt->>'customer_id'=a.customer_id AND v.receipt->>'customer_id'=a.customer_id AND e.event_type='customer.subscription.created' AND v.event_type='invoice.paid' AND v.event_status='paid' AND v.billing_reason='subscription_create' AND v.amount_due_cents=0 AND v.amount_paid_cents=0) THEN 'confirmed'
 WHEN EXISTS(SELECT 1 FROM app_private.mx_stripe_qa_subscription_events e WHERE e.qa_reference=a.qa_reference) THEN 'review'
 ELSE 'pending' END FROM app_private.mx_qa_recurring_checkout_attempts a WHERE a.order_id=o.id AND a.user_id=auth.uid()),'not_started')) ORDER BY o.created_at DESC),'[]'::jsonb)
 INTO result FROM app_private.mx_qa_orders o JOIN app_private.mx_invoice_draft_records d ON d.id=o.draft_id AND d.is_test JOIN public.veil_clients c ON c.id=o.client_id LEFT JOIN public.veil_invoices i ON i.id=o.invoice_id
 WHERE c.client_code='QA-MXC-20261207-PORTAL' AND c.business_name LIKE 'SANDBOX QA ONLY%' AND EXISTS(SELECT 1 FROM public.veil_client_users u WHERE u.client_id=c.id AND u.user_id=auth.uid() AND u.active) AND (o.accepted_by IS NULL OR o.accepted_by=auth.uid());
 RETURN result;
END;$function$
;
COMMIT;
