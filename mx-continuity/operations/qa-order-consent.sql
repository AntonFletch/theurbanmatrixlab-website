-- QA-only written-order/consent lifecycle. No real customer or live Stripe access.
CREATE TABLE app_private.mx_qa_orders (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 draft_id uuid NOT NULL UNIQUE REFERENCES app_private.mx_invoice_draft_records(id) ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES public.veil_clients(id) ON DELETE RESTRICT,
 terms_version text NOT NULL CHECK(terms_version='2026-12-07'),
 scope_reference text NOT NULL CHECK(scope_reference ~ '^QA-MXC-[A-Za-z0-9-]{1,100}$'),
 manifest jsonb NOT NULL CHECK(manifest->>'status'='draft_only' AND manifest->'payment_authorized'='false'::jsonb),
 promotion_addon text,
 discount_cents integer NOT NULL CHECK(discount_cents>=0),
 setup_due_cents integer NOT NULL CHECK(setup_due_cents>0),
 owner_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 accepted_by uuid,
 accepted_at timestamptz,
 invoice_id uuid UNIQUE REFERENCES public.veil_invoices(id) ON DELETE RESTRICT,
 CHECK ((accepted_by IS NULL AND accepted_at IS NULL AND invoice_id IS NULL) OR (accepted_by IS NOT NULL AND accepted_at IS NOT NULL AND invoice_id IS NOT NULL))
);
ALTER TABLE app_private.mx_qa_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.mx_qa_orders FROM PUBLIC,anon,authenticated;
CREATE TABLE app_private.mx_qa_recurring_authorizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_id uuid NOT NULL REFERENCES app_private.mx_qa_orders(id) ON DELETE RESTRICT,
 service_code text NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 frequency text NOT NULL CHECK(frequency='month'),
 go_live_date date NOT NULL,
 first_charge_date date NOT NULL CHECK(first_charge_date>=go_live_date+30),
 go_live_reference text NOT NULL CHECK(go_live_reference ~ '^QA-MXC-[A-Za-z0-9-]{1,100}$'),
 terms_version text NOT NULL CHECK(terms_version='2026-12-07'),
 accepted_by uuid NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id,service_code)
);
ALTER TABLE app_private.mx_qa_recurring_authorizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.mx_qa_recurring_authorizations FROM PUBLIC,anon,authenticated;

CREATE FUNCTION app_private.mx_prepare_qa_order(p_draft_id uuid,p_client_id uuid,p_scope_reference text,p_promotion_addon text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE d app_private.mx_invoice_draft_records%ROWTYPE; o app_private.mx_qa_orders%ROWTYPE; discount int:=0; total int; line jsonb; eligible_count int;
BEGIN
 IF auth.uid() IS NULL OR app_private.veil_current_rank()<>6 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner_required'; END IF;
 IF p_scope_reference IS NULL OR p_scope_reference !~ '^QA-MXC-[A-Za-z0-9-]{1,100}CREATE FUNCTION app_private.mx_accept_qa_order(p_order_id uuid,p_expected_total int,p_terms_version text,p_affirmative boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE o app_private.mx_qa_orders%ROWTYPE; invoice uuid;
BEGIN
 IF auth.uid() IS NULL OR p_affirmative IS DISTINCT FROM true THEN RAISE EXCEPTION 'affirmative_qa_acceptance_required'; END IF;
 SELECT * INTO o FROM app_private.mx_qa_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR NOT app_private.veil_client_has_access(o.client_id) OR NOT EXISTS(SELECT 1 FROM public.veil_clients c WHERE c.id=o.client_id AND c.client_code LIKE 'QA-MXC-%' AND c.business_name LIKE 'SANDBOX QA ONLY%') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_client_required'; END IF;
 IF p_expected_total IS DISTINCT FROM o.setup_due_cents OR p_terms_version IS DISTINCT FROM o.terms_version THEN RAISE EXCEPTION 'qa_acceptance_mismatch'; END IF;
 IF o.accepted_at IS NOT NULL THEN
  IF o.accepted_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'qa_acceptance_conflict'; END IF;
  RETURN jsonb_build_object('order_id',o.id,'invoice_id',o.invoice_id,'status','draft','test_only',true,'payment_enabled',false);
 END IF;
 INSERT INTO public.veil_invoices(invoice_no,client_id,description,amount_cents,currency,status,processor,external_invoice_id)
 VALUES('QA-MXC-COMBINED-'||o.id::text,o.client_id,'SANDBOX ONLY — accepted itemized test order; not payable',o.setup_due_cents,'usd','draft','stripe_test_combined','qa-order:'||o.id::text) RETURNING id INTO invoice;
 UPDATE app_private.mx_qa_orders SET accepted_by=auth.uid(),accepted_at=now(),invoice_id=invoice WHERE id=o.id;
 RETURN jsonb_build_object('order_id',o.id,'invoice_id',invoice,'status','draft','test_only',true,'payment_enabled',false);
END;
$fn$;
CREATE FUNCTION app_private.mx_authorize_qa_recurring(p_order_id uuid,p_service_code text,p_expected_amount int,p_go_live date,p_first_charge date,p_go_live_reference text,p_terms_version text,p_affirmative boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE o app_private.mx_qa_orders%ROWTYPE; a app_private.mx_qa_recurring_authorizations%ROWTYPE; line jsonb;
BEGIN
 IF auth.uid() IS NULL OR p_affirmative IS DISTINCT FROM true THEN RAISE EXCEPTION 'separate_qa_consent_required'; END IF;
 SELECT * INTO o FROM app_private.mx_qa_orders WHERE id=p_order_id;
 IF NOT FOUND OR o.accepted_at IS NULL OR o.accepted_by IS DISTINCT FROM auth.uid() OR NOT app_private.veil_client_has_access(o.client_id) OR NOT EXISTS(SELECT 1 FROM public.veil_clients c WHERE c.id=o.client_id AND c.client_code LIKE 'QA-MXC-%' AND c.business_name LIKE 'SANDBOX QA ONLY%') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='accepted_qa_order_required'; END IF;
 IF p_go_live IS NULL OR p_first_charge IS NULL OR p_first_charge<p_go_live+30 OR p_go_live_reference IS NULL OR p_go_live_reference !~ '^QA-MXC-[A-Za-z0-9-]{1,100}$' OR p_terms_version IS DISTINCT FROM o.terms_version THEN RAISE EXCEPTION 'qa_service_start_invalid'; END IF;
 SELECT l INTO line FROM jsonb_array_elements(o.manifest->'monthly_lines') l WHERE l->>'code'=p_service_code AND l->>'pricing_kind'='recurring';
 IF NOT FOUND OR p_expected_amount IS DISTINCT FROM (line->>'line_total_cents')::int THEN RAISE EXCEPTION 'qa_recurring_amount_mismatch'; END IF;
 INSERT INTO app_private.mx_qa_recurring_authorizations(order_id,service_code,amount_cents,frequency,go_live_date,first_charge_date,go_live_reference,terms_version,accepted_by)
 VALUES(o.id,p_service_code,p_expected_amount,'month',p_go_live,p_first_charge,p_go_live_reference,p_terms_version,auth.uid())
 ON CONFLICT(order_id,service_code) DO NOTHING;
 SELECT * INTO STRICT a FROM app_private.mx_qa_recurring_authorizations WHERE order_id=o.id AND service_code=p_service_code;
 IF a.amount_cents IS DISTINCT FROM p_expected_amount OR a.go_live_date IS DISTINCT FROM p_go_live OR a.first_charge_date IS DISTINCT FROM p_first_charge OR a.go_live_reference IS DISTINCT FROM p_go_live_reference OR a.accepted_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'qa_recurring_conflict'; END IF;
 RETURN jsonb_build_object('authorization_id',a.id,'amount_cents',a.amount_cents,'first_charge_date',a.first_charge_date,'test_only',true,'subscription_created',false,'payment_enabled',false);
END;
$fn$;
REVOKE ALL ON FUNCTION app_private.mx_prepare_qa_order(uuid,uuid,text,text),app_private.mx_accept_qa_order(uuid,int,text,boolean),app_private.mx_authorize_qa_recurring(uuid,text,int,date,date,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.mx_prepare_qa_order(uuid,uuid,text,text),app_private.mx_accept_qa_order(uuid,int,text,boolean),app_private.mx_authorize_qa_recurring(uuid,text,int,date,date,text,text,boolean) TO authenticated;
 THEN RAISE EXCEPTION 'qa_scope_reference_required'; END IF;
 SELECT * INTO d FROM app_private.mx_invoice_draft_records WHERE id=p_draft_id AND is_test=true;
 IF NOT FOUND THEN RAISE EXCEPTION 'qa_draft_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.veil_clients c WHERE c.id=p_client_id AND c.client_code LIKE 'QA-MXC-%' AND c.business_name LIKE 'SANDBOX QA ONLY%') THEN RAISE EXCEPTION 'qa_client_required'; END IF;
 IF d.manifest->>'setup_estimate_cents' IS NULL OR d.manifest->>'setup_is_starting'<>'false' OR (d.manifest->'blockers') ? 'overlapping_deliverables' OR (d.manifest->'blockers') ? 'scope_and_price_confirmation' THEN RAISE EXCEPTION 'manual_quote_required'; END IF;
 IF d.manifest IS DISTINCT FROM public.mx_combined_invoice_draft(d.package_key,d.addon_ids,d.website_count,d.care_requested) THEN RAISE EXCEPTION 'stale_draft'; END IF;
 -- One eligible fixed-price add-on, including bundles, selected deterministically.
 IF d.manifest->>'promotion_pending'<>'false' OR d.manifest->>'setup_after_promotion_cents' IS NULL THEN RAISE EXCEPTION 'manual_quote_required'; END IF;
 IF p_promotion_addon IS NOT NULL AND p_promotion_addon IS DISTINCT FROM d.manifest->>'promotion_addon_id' THEN RAISE EXCEPTION 'invalid_promotion_selection'; END IF;
 p_promotion_addon:=d.manifest->>'promotion_addon_id';
 discount:=(d.manifest->>'promotion_discount_cents')::int;
 total:=(d.manifest->>'setup_after_promotion_cents')::int;
 INSERT INTO app_private.mx_qa_orders(draft_id,client_id,terms_version,scope_reference,manifest,promotion_addon,discount_cents,setup_due_cents,owner_id)
 VALUES(d.id,p_client_id,'2026-12-07',p_scope_reference,d.manifest,p_promotion_addon,discount,total,auth.uid())
 ON CONFLICT(draft_id) DO NOTHING;
 SELECT * INTO STRICT o FROM app_private.mx_qa_orders WHERE draft_id=d.id;
 IF o.client_id IS DISTINCT FROM p_client_id OR o.scope_reference IS DISTINCT FROM p_scope_reference OR o.promotion_addon IS DISTINCT FROM p_promotion_addon THEN RAISE EXCEPTION 'qa_order_conflict'; END IF;
 RETURN jsonb_build_object('order_id',o.id,'setup_due_cents',o.setup_due_cents,'discount_cents',o.discount_cents,'terms_version',o.terms_version,'test_only',true,'payment_enabled',false);
END;
$fn$;
CREATE FUNCTION app_private.mx_accept_qa_order(p_order_id uuid,p_expected_total int,p_terms_version text,p_affirmative boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE o app_private.mx_qa_orders%ROWTYPE; invoice uuid;
BEGIN
 IF auth.uid() IS NULL OR p_affirmative IS DISTINCT FROM true THEN RAISE EXCEPTION 'affirmative_qa_acceptance_required'; END IF;
 SELECT * INTO o FROM app_private.mx_qa_orders WHERE id=p_order_id FOR UPDATE;
 IF NOT FOUND OR NOT app_private.veil_client_has_access(o.client_id) OR NOT EXISTS(SELECT 1 FROM public.veil_clients c WHERE c.id=o.client_id AND c.client_code LIKE 'QA-MXC-%' AND c.business_name LIKE 'SANDBOX QA ONLY%') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_client_required'; END IF;
 IF p_expected_total IS DISTINCT FROM o.setup_due_cents OR p_terms_version IS DISTINCT FROM o.terms_version THEN RAISE EXCEPTION 'qa_acceptance_mismatch'; END IF;
 IF o.accepted_at IS NOT NULL THEN
  IF o.accepted_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'qa_acceptance_conflict'; END IF;
  RETURN jsonb_build_object('order_id',o.id,'invoice_id',o.invoice_id,'status','draft','test_only',true,'payment_enabled',false);
 END IF;
 INSERT INTO public.veil_invoices(invoice_no,client_id,description,amount_cents,currency,status,processor,external_invoice_id)
 VALUES('QA-MXC-COMBINED-'||o.id::text,o.client_id,'SANDBOX ONLY — accepted itemized test order; not payable',o.setup_due_cents,'usd','draft','stripe_test_combined','qa-order:'||o.id::text) RETURNING id INTO invoice;
 UPDATE app_private.mx_qa_orders SET accepted_by=auth.uid(),accepted_at=now(),invoice_id=invoice WHERE id=o.id;
 RETURN jsonb_build_object('order_id',o.id,'invoice_id',invoice,'status','draft','test_only',true,'payment_enabled',false);
END;
$fn$;
CREATE FUNCTION app_private.mx_authorize_qa_recurring(p_order_id uuid,p_service_code text,p_expected_amount int,p_go_live date,p_first_charge date,p_go_live_reference text,p_terms_version text,p_affirmative boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE o app_private.mx_qa_orders%ROWTYPE; a app_private.mx_qa_recurring_authorizations%ROWTYPE; line jsonb;
BEGIN
 IF auth.uid() IS NULL OR p_affirmative IS DISTINCT FROM true THEN RAISE EXCEPTION 'separate_qa_consent_required'; END IF;
 SELECT * INTO o FROM app_private.mx_qa_orders WHERE id=p_order_id;
 IF NOT FOUND OR o.accepted_at IS NULL OR o.accepted_by IS DISTINCT FROM auth.uid() OR NOT app_private.veil_client_has_access(o.client_id) OR NOT EXISTS(SELECT 1 FROM public.veil_clients c WHERE c.id=o.client_id AND c.client_code LIKE 'QA-MXC-%' AND c.business_name LIKE 'SANDBOX QA ONLY%') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='accepted_qa_order_required'; END IF;
 IF p_go_live IS NULL OR p_first_charge IS NULL OR p_first_charge<p_go_live+30 OR p_go_live_reference IS NULL OR p_go_live_reference !~ '^QA-MXC-[A-Za-z0-9-]{1,100}$' OR p_terms_version IS DISTINCT FROM o.terms_version THEN RAISE EXCEPTION 'qa_service_start_invalid'; END IF;
 SELECT l INTO line FROM jsonb_array_elements(o.manifest->'monthly_lines') l WHERE l->>'code'=p_service_code AND l->>'pricing_kind'='recurring';
 IF NOT FOUND OR p_expected_amount IS DISTINCT FROM (line->>'line_total_cents')::int THEN RAISE EXCEPTION 'qa_recurring_amount_mismatch'; END IF;
 INSERT INTO app_private.mx_qa_recurring_authorizations(order_id,service_code,amount_cents,frequency,go_live_date,first_charge_date,go_live_reference,terms_version,accepted_by)
 VALUES(o.id,p_service_code,p_expected_amount,'month',p_go_live,p_first_charge,p_go_live_reference,p_terms_version,auth.uid())
 ON CONFLICT(order_id,service_code) DO NOTHING;
 SELECT * INTO STRICT a FROM app_private.mx_qa_recurring_authorizations WHERE order_id=o.id AND service_code=p_service_code;
 IF a.amount_cents IS DISTINCT FROM p_expected_amount OR a.go_live_date IS DISTINCT FROM p_go_live OR a.first_charge_date IS DISTINCT FROM p_first_charge OR a.go_live_reference IS DISTINCT FROM p_go_live_reference OR a.accepted_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'qa_recurring_conflict'; END IF;
 RETURN jsonb_build_object('authorization_id',a.id,'amount_cents',a.amount_cents,'first_charge_date',a.first_charge_date,'test_only',true,'subscription_created',false,'payment_enabled',false);
END;
$fn$;
REVOKE ALL ON FUNCTION app_private.mx_prepare_qa_order(uuid,uuid,text,text),app_private.mx_accept_qa_order(uuid,int,text,boolean),app_private.mx_authorize_qa_recurring(uuid,text,int,date,date,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.mx_prepare_qa_order(uuid,uuid,text,text),app_private.mx_accept_qa_order(uuid,int,text,boolean),app_private.mx_authorize_qa_recurring(uuid,text,int,date,date,text,text,boolean) TO authenticated;
