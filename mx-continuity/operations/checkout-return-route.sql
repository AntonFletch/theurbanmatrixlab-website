CREATE OR REPLACE FUNCTION public.veil_reserve_setup_checkout(p_invoice_id uuid, p_user_id uuid, p_price_id text, p_origin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
 i public.veil_invoices%rowtype;
 c public.veil_setup_checkouts%rowtype;
 v_id uuid := gen_random_uuid();
 v_expected_price text;
BEGIN
 SELECT * INTO i FROM public.veil_invoices WHERE id=p_invoice_id FOR UPDATE;
 IF NOT FOUND OR i.status <> 'open' OR i.amount_cents NOT IN (8900,19900,40000)
    OR i.currency <> 'usd' OR i.client_id IS NULL THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invoice_not_payable';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM public.veil_client_users
  WHERE client_id=i.client_id AND user_id=p_user_id AND active=true
 ) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='forbidden';
 END IF;
 v_expected_price := CASE i.amount_cents
  WHEN 8900 THEN 'price_1UXffR2MIL5NQl5ifCTRYHC9'
  WHEN 19900 THEN 'price_1UXffV2MIL5NQl5iOOQ3HHNJ'
  WHEN 40000 THEN 'price_1UXffY2MIL5NQl5ifWy6YnaF'
  ELSE NULL END;
 IF p_price_id IS DISTINCT FROM v_expected_price THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='price_not_approved';
 END IF;
 IF COALESCE(p_origin,'') !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?$' THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid_configuration';
 END IF;
 INSERT INTO public.veil_setup_checkouts(id,invoice_id,parameters)
 VALUES(v_id,i.id,jsonb_build_object(
  'mode','payment',
  'line_items',jsonb_build_array(jsonb_build_object('price',p_price_id,'quantity',1)),
  'client_reference_id',v_id::text,
  'integration_identifier','mx_setup_'||substr(replace(gen_random_uuid()::text,'-',''),1,8),
  'success_url',p_origin||'/mx-continuity/billing-return.html?state=returned',
  'cancel_url',p_origin||'/mx-continuity/billing-return.html?state=cancelled'
 )) ON CONFLICT(invoice_id) DO NOTHING;
 SELECT * INTO c FROM public.veil_setup_checkouts WHERE invoice_id=i.id FOR UPDATE;
 IF c.created_at < now()-interval '23 hours' OR c.status NOT IN ('prepared','open') THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='checkout_requires_review';
 END IF;
 IF c.parameters->'line_items'->0->>'price' IS DISTINCT FROM p_price_id THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='checkout_price_conflict';
 END IF;
 RETURN jsonb_build_object('id',c.id,'parameters',c.parameters,'session_url',c.session_url);
END;
$function$
