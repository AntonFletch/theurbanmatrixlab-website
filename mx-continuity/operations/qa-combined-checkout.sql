-- Dedicated QA-only combined checkout. No production keys, customers or subscriptions.
CREATE TABLE app_private.mx_qa_combined_checkouts (
 order_id uuid PRIMARY KEY REFERENCES app_private.mx_qa_orders(id) ON DELETE RESTRICT,
 invoice_id uuid NOT NULL UNIQUE REFERENCES public.veil_invoices(id) ON DELETE RESTRICT,
 user_id uuid NOT NULL,
 spec jsonb NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 session_id text UNIQUE CHECK(session_id IS NULL OR session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 payment_intent_id text UNIQUE CHECK(payment_intent_id IS NULL OR payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
 state text NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','open','paid','refunded','review')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app_private.mx_qa_combined_events (
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_[A-Za-z0-9_]+$'),
 order_id uuid NOT NULL REFERENCES app_private.mx_qa_combined_checkouts(order_id) ON DELETE RESTRICT,
 receipt jsonb NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app_private.mx_qa_combined_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.mx_qa_combined_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.mx_qa_combined_checkouts,app_private.mx_qa_combined_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON app_private.mx_qa_combined_checkouts TO service_role;
GRANT SELECT,INSERT ON app_private.mx_qa_combined_events TO service_role;
GRANT SELECT ON app_private.mx_qa_orders,app_private.mx_invoice_draft_records TO service_role;

CREATE FUNCTION app_private.mx_qa_my_orders() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_customer_required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.veil_clients c JOIN public.veil_client_users u ON u.client_id=c.id WHERE c.client_code='QA-MXC-20261207-PORTAL' AND c.business_name LIKE 'SANDBOX QA ONLY%' AND u.user_id=auth.uid() AND u.active) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_customer_required'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',o.id,'scope_reference',o.scope_reference,'terms_version',o.terms_version,'manifest',o.manifest,'setup_due_cents',o.setup_due_cents,'accepted',o.accepted_at IS NOT NULL,'invoice_id',o.invoice_id,'invoice_status',i.status) ORDER BY o.created_at DESC),'[]'::jsonb)
 INTO result FROM app_private.mx_qa_orders o JOIN app_private.mx_invoice_draft_records d ON d.id=o.draft_id AND d.is_test JOIN public.veil_clients c ON c.id=o.client_id LEFT JOIN public.veil_invoices i ON i.id=o.invoice_id
 WHERE c.client_code='QA-MXC-20261207-PORTAL' AND c.business_name LIKE 'SANDBOX QA ONLY%' AND EXISTS(SELECT 1 FROM public.veil_client_users u WHERE u.client_id=c.id AND u.user_id=auth.uid() AND u.active) AND (o.accepted_by IS NULL OR o.accepted_by=auth.uid());
 RETURN result;
END;$fn$;
CREATE FUNCTION public.mx_qa_my_orders() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT app_private.mx_qa_my_orders() $fn$;
CREATE FUNCTION public.mx_qa_accept_my_order(p_order_id uuid,p_expected_total integer,p_terms_version text,p_affirmative boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(app_private.mx_qa_my_orders()) x WHERE x->>'order_id'=p_order_id::text) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='qa_order_not_available'; END IF;
 RETURN app_private.mx_accept_qa_order(p_order_id,p_expected_total,p_terms_version,p_affirmative);
END;$fn$;
REVOKE ALL ON FUNCTION app_private.mx_qa_my_orders(),public.mx_qa_my_orders(),public.mx_qa_accept_my_order(uuid,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.mx_qa_my_orders(),public.mx_qa_my_orders(),public.mx_qa_accept_my_order(uuid,integer,text,boolean) TO authenticated;

CREATE FUNCTION public.mx_reserve_qa_combined_checkout(p_order_id uuid,p_user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE o app_private.mx_qa_orders%ROWTYPE; a app_private.mx_qa_combined_checkouts%ROWTYPE; spec jsonb; lines jsonb; line_count integer; gross integer; discounted integer;
BEGIN
 SELECT q.* INTO o FROM app_private.mx_qa_orders q JOIN app_private.mx_invoice_draft_records d ON d.id=q.draft_id AND d.is_test
 JOIN public.veil_clients c ON c.id=q.client_id
 JOIN public.veil_invoices i ON i.id=q.invoice_id AND i.client_id=q.client_id AND i.processor='stripe_test_combined' AND i.currency='usd' AND i.amount_cents=q.setup_due_cents AND i.status IN ('draft','open')
 WHERE q.id=p_order_id AND q.accepted_by=p_user_id AND q.accepted_at IS NOT NULL AND c.client_code='QA-MXC-20261207-PORTAL' AND c.business_name LIKE 'SANDBOX QA ONLY%'
 AND EXISTS(SELECT 1 FROM public.veil_client_users u WHERE u.client_id=c.id AND u.user_id=p_user_id AND u.active);
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='accepted_qa_order_required'; END IF;
 IF o.manifest->>'promotion_pending' IS DISTINCT FROM 'false' OR o.manifest->>'setup_after_promotion_cents' IS DISTINCT FROM o.setup_due_cents::text THEN RAISE EXCEPTION 'qa_order_price_mismatch'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',l->>'code','price_id',c.scope_limits->>'stripe_test_price_id','quantity',1,'unit_cents',c.setup_cents,'promotion',coalesce(l->>'code'='mx-addon-'||o.promotion_addon,false)) ORDER BY l->>'code' COLLATE "C"),'[]'::jsonb),count(*),coalesce(sum(c.setup_cents),0)
 INTO lines,line_count,gross FROM jsonb_array_elements(o.manifest->'setup_lines') l JOIN public.veil_service_catalog c ON c.code=l->>'code' AND c.kind='one_time'
 WHERE l->>'pricing_kind'='fixed' AND l->>'quantity'='1' AND l->>'unit_cents'=c.setup_cents::text AND l->>'line_total_cents'=c.setup_cents::text
 AND c.scope_limits->>'stripe_price_mode'='test' AND coalesce(c.scope_limits->>'stripe_test_price_id','') ~ '^price_[A-Za-z0-9]+$';
 SELECT coalesce(sum((l->>'unit_cents')::integer/10),0) INTO discounted FROM jsonb_array_elements(lines) l WHERE l->>'promotion'='true';
 IF line_count<>jsonb_array_length(o.manifest->'setup_lines') OR line_count<1 OR gross-discounted<>o.setup_due_cents OR discounted<>o.discount_cents OR (SELECT count(*) FROM jsonb_array_elements(lines) l WHERE l->>'promotion'='true')>1 THEN RAISE EXCEPTION 'qa_catalog_mismatch'; END IF;
 spec:=jsonb_build_object('lines',lines,'amount_cents',o.setup_due_cents,'discount_cents',o.discount_cents,'currency','usd');
 INSERT INTO app_private.mx_qa_combined_checkouts(order_id,invoice_id,user_id,spec,amount_cents) VALUES(o.id,o.invoice_id,p_user_id,spec,o.setup_due_cents) ON CONFLICT(order_id) DO NOTHING;
 SELECT * INTO STRICT a FROM app_private.mx_qa_combined_checkouts WHERE order_id=o.id FOR UPDATE;
 IF a.user_id<>p_user_id OR a.invoice_id<>o.invoice_id OR a.spec IS DISTINCT FROM spec OR a.state NOT IN ('reserved','open') OR (a.session_id IS NULL AND a.created_at<now()-interval '20 minutes') THEN RAISE EXCEPTION 'qa_checkout_requires_review'; END IF;
 RETURN spec||jsonb_build_object('order_id',a.order_id,'session_id',a.session_id);
END;$fn$;
CREATE FUNCTION public.mx_bind_qa_combined_checkout(p_order_id uuid,p_session jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE a app_private.mx_qa_combined_checkouts%ROWTYPE; sid text;
BEGIN
 SELECT * INTO a FROM app_private.mx_qa_combined_checkouts WHERE order_id=p_order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'qa_checkout_missing'; END IF;
 sid:=p_session->>'id';
 IF p_session->'livemode' IS DISTINCT FROM 'false'::jsonb OR p_session->>'mode' IS DISTINCT FROM 'payment' OR p_session->>'status' IS DISTINCT FROM 'open' OR p_session->>'payment_status' IS DISTINCT FROM 'unpaid' OR p_session->>'currency' IS DISTINCT FROM 'usd' OR p_session->>'client_reference_id' IS DISTINCT FROM p_order_id::text OR p_session->>'amount_total' IS DISTINCT FROM a.amount_cents::text OR coalesce(sid,'') !~ '^cs_test_[A-Za-z0-9]+$' OR (a.session_id IS NOT NULL AND a.session_id<>sid) OR a.state NOT IN ('reserved','open') THEN RAISE EXCEPTION 'qa_session_mismatch'; END IF;
 UPDATE app_private.mx_qa_combined_checkouts SET session_id=sid,state='open' WHERE order_id=p_order_id;
 UPDATE public.veil_invoices SET status='open',description='SANDBOX ONLY — accepted combined test order; no real money' WHERE id=a.invoice_id AND status='draft';
 RETURN jsonb_build_object('ok',true,'session_id',sid);
END;$fn$;
CREATE FUNCTION public.mx_record_qa_combined_event(p_event jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE a app_private.mx_qa_combined_checkouts%ROWTYPE; t text; previous jsonb; event_id_value text; pid text; n integer;
BEGIN
 IF p_event->'livemode' IS DISTINCT FROM 'false'::jsonb OR p_event->>'test_only' IS DISTINCT FROM 'true' OR p_event->>'business' IS DISTINCT FROM 'mx_continuity' THEN RAISE EXCEPTION 'wrong_qa_mode'; END IF;
 t:=p_event->>'type';event_id_value:=p_event->>'id';pid:=p_event->>'payment_intent';
 IF t NOT IN ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed','charge.refunded') OR coalesce(event_id_value,'') !~ '^evt_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'invalid_qa_event'; END IF;
 SELECT * INTO a FROM app_private.mx_qa_combined_checkouts WHERE order_id::text=p_event->>'order_id' FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'ignored',true); END IF;
 SELECT receipt INTO previous FROM app_private.mx_qa_combined_events WHERE event_id=event_id_value;
 IF FOUND THEN IF previous IS DISTINCT FROM p_event THEN RAISE EXCEPTION 'qa_event_replay_conflict'; END IF; RETURN jsonb_build_object('ok',true,'replayed',true); END IF;
 IF a.session_id IS NULL THEN RAISE EXCEPTION 'qa_session_not_bound'; END IF;
 IF p_event->>'currency' IS DISTINCT FROM 'usd' THEN RAISE EXCEPTION 'qa_currency_mismatch'; END IF;
 IF t='charge.refunded' THEN
  IF a.payment_intent_id IS NULL OR pid IS DISTINCT FROM a.payment_intent_id OR p_event->>'amount' IS DISTINCT FROM a.amount_cents::text OR coalesce(p_event->>'amount_refunded','') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'qa_refund_mismatch'; END IF;
  n:=(p_event->>'amount_refunded')::integer;
  IF n>a.amount_cents THEN RAISE EXCEPTION 'qa_refund_amount_invalid'; END IF;
  IF n=a.amount_cents THEN UPDATE app_private.mx_qa_combined_checkouts SET state='refunded' WHERE order_id=a.order_id; UPDATE public.veil_invoices SET status='refunded' WHERE id=a.invoice_id AND status='paid';
  ELSE UPDATE app_private.mx_qa_combined_checkouts SET state='review' WHERE order_id=a.order_id AND state='paid'; END IF;
 ELSE
  IF p_event->>'object_id' IS DISTINCT FROM a.session_id OR p_event->>'client_reference_id' IS DISTINCT FROM a.order_id::text OR p_event->>'amount_total' IS DISTINCT FROM a.amount_cents::text OR p_event->>'mode' IS DISTINCT FROM 'payment' THEN RAISE EXCEPTION 'qa_checkout_mismatch'; END IF;
  IF t<>'checkout.session.async_payment_failed' AND p_event->>'payment_status'='paid' THEN
    IF coalesce(pid,'') !~ '^pi_[A-Za-z0-9]+$' OR (a.payment_intent_id IS NOT NULL AND a.payment_intent_id<>pid) THEN RAISE EXCEPTION 'qa_payment_mismatch'; END IF;
    UPDATE app_private.mx_qa_combined_checkouts SET state='paid',payment_intent_id=pid WHERE order_id=a.order_id AND state='open';
    UPDATE public.veil_invoices SET status='paid',paid_at=now() WHERE id=a.invoice_id AND status='open' AND a.state='open';
  END IF;
 END IF;
 INSERT INTO app_private.mx_qa_combined_events(event_id,order_id,receipt) VALUES(event_id_value,a.order_id,p_event);
 RETURN jsonb_build_object('ok',true,'replayed',false);
END;$fn$;
REVOKE ALL ON FUNCTION public.mx_reserve_qa_combined_checkout(uuid,uuid),public.mx_bind_qa_combined_checkout(uuid,jsonb),public.mx_record_qa_combined_event(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_reserve_qa_combined_checkout(uuid,uuid),public.mx_bind_qa_combined_checkout(uuid,jsonb),public.mx_record_qa_combined_event(jsonb) TO service_role;
