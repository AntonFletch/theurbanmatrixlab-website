-- Signed sandbox subscription evidence only. No live charges, entitlements or email.
CREATE TABLE app_private.mx_stripe_qa_subscription_registry (
 qa_reference text PRIMARY KEY CHECK(qa_reference ~ '^MXC-[0-9]{8}-RECURRING-[A-Z0-9-]{1,40}$'),
 stripe_customer_id text NOT NULL CHECK(stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
 expected_monthly_cents integer NOT NULL CHECK(expected_monthly_cents>0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app_private.mx_stripe_qa_subscription_events (
 stripe_event_id text PRIMARY KEY CHECK(stripe_event_id ~ '^evt_[A-Za-z0-9_]+$'),
 qa_reference text NOT NULL REFERENCES app_private.mx_stripe_qa_subscription_registry(qa_reference),
 event_type text NOT NULL CHECK(event_type IN ('customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed')),
 object_id text NOT NULL,subscription_id text NOT NULL,
 event_status text NOT NULL,amount_due_cents integer,amount_paid_cents integer,
 billing_reason text,event_created bigint NOT NULL,received_at timestamptz NOT NULL DEFAULT now(),
 receipt jsonb NOT NULL
);
ALTER TABLE app_private.mx_stripe_qa_subscription_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.mx_stripe_qa_subscription_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.mx_stripe_qa_subscription_registry,app_private.mx_stripe_qa_subscription_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON app_private.mx_stripe_qa_subscription_registry TO service_role;
GRANT SELECT,INSERT ON app_private.mx_stripe_qa_subscription_events TO service_role;
CREATE FUNCTION public.mx_record_qa_subscription_event(p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE r app_private.mx_stripe_qa_subscription_registry%ROWTYPE; previous jsonb; typ text; amt_due integer; amt_paid integer; recorded integer;
BEGIN
 IF p_event->'livemode' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'wrong_mode'; END IF;
 typ:=p_event->>'type';
 IF typ IS NULL OR typ NOT IN ('customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid','invoice.payment_failed') THEN RETURN jsonb_build_object('ok',true,'ignored',true); END IF;
 IF p_event->>'test_only' IS DISTINCT FROM 'true' OR p_event->>'business' IS DISTINCT FROM 'mx_continuity' THEN RETURN jsonb_build_object('ok',true,'ignored',true); END IF;
 SELECT * INTO r FROM app_private.mx_stripe_qa_subscription_registry WHERE qa_reference=p_event->>'qa_reference' AND stripe_customer_id=p_event->>'customer_id';
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'ignored',true); END IF;
 IF coalesce(p_event->>'id','') !~ '^evt_[A-Za-z0-9_]+$' OR coalesce(p_event->>'subscription_id','') !~ '^sub_[A-Za-z0-9_]+$' OR coalesce(p_event->>'status','')='' OR coalesce(p_event->>'created','') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'invalid_qa_event'; END IF;
 IF typ LIKE 'invoice.%' THEN
  IF coalesce(p_event->>'object_id','') !~ '^in_[A-Za-z0-9_]+$' OR p_event->>'currency' IS DISTINCT FROM 'usd' OR coalesce(p_event->>'amount_due','') !~ '^[0-9]+$' OR coalesce(p_event->>'amount_paid','') !~ '^[0-9]+$' THEN RAISE EXCEPTION 'invalid_qa_invoice'; END IF;
  amt_due:=(p_event->>'amount_due')::integer;amt_paid:=(p_event->>'amount_paid')::integer;
  IF NOT (amt_due=r.expected_monthly_cents OR (amt_due=0 AND p_event->>'billing_reason'='subscription_create' AND typ='invoice.paid')) THEN RAISE EXCEPTION 'unexpected_qa_amount'; END IF;
  IF (typ='invoice.paid' AND (p_event->>'status'<>'paid' OR amt_paid<>amt_due)) OR (typ='invoice.payment_failed' AND (p_event->>'status'<>'open' OR amt_paid<>0)) THEN RAISE EXCEPTION 'qa_payment_state_mismatch'; END IF;
 ELSE
  IF p_event->>'object_id' IS DISTINCT FROM p_event->>'subscription_id' THEN RAISE EXCEPTION 'qa_subscription_mismatch'; END IF;
 END IF;
 INSERT INTO app_private.mx_stripe_qa_subscription_events(stripe_event_id,qa_reference,event_type,object_id,subscription_id,event_status,amount_due_cents,amount_paid_cents,billing_reason,event_created,receipt)
 VALUES(p_event->>'id',r.qa_reference,typ,p_event->>'object_id',p_event->>'subscription_id',p_event->>'status',amt_due,amt_paid,p_event->>'billing_reason',(p_event->>'created')::bigint,p_event)
 ON CONFLICT(stripe_event_id) DO NOTHING;
 GET DIAGNOSTICS recorded=ROW_COUNT;
 IF recorded=0 THEN
   SELECT receipt INTO previous FROM app_private.mx_stripe_qa_subscription_events WHERE stripe_event_id=p_event->>'id';
   IF previous IS DISTINCT FROM p_event THEN RAISE EXCEPTION 'qa_event_replay_conflict'; END IF;
 END IF;
 RETURN jsonb_build_object('ok',true,'replayed',recorded=0);
END;$fn$;
REVOKE ALL ON FUNCTION public.mx_record_qa_subscription_event(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_record_qa_subscription_event(jsonb) TO service_role;
