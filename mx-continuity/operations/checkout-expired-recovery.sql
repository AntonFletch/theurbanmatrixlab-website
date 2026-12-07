-- MX Continuity sandbox-only recovery. Apply only after isolated regression proof and deployment coordination.
-- No real payments, production Stripe keys or subscriptions are enabled by this migration.
create table if not exists app_private.mx_expired_setup_history (
 stripe_session_id text primary key check (stripe_session_id ~ '^cs_test_[A-Za-z0-9]+$'),
 checkout_id uuid not null references public.veil_setup_checkouts(id),
 expired_at timestamptz not null,
 replaced_at timestamptz not null default now(),
 attempt_token uuid not null unique
);
alter table app_private.mx_expired_setup_history enable row level security;
revoke all on app_private.mx_expired_setup_history from public, anon, authenticated;
grant select,insert on app_private.mx_expired_setup_history to service_role;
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
  'allowed_payment_method_types',jsonb_build_array('card'),
  'line_items',jsonb_build_array(jsonb_build_object('price',p_price_id,'quantity',1)),
  'client_reference_id',v_id::text,
  'integration_identifier','mx_setup_'||substr(replace(gen_random_uuid()::text,'-',''),1,8),
  'success_url',p_origin||'/mx-continuity/billing-return.html?state=returned',
  'cancel_url',p_origin||'/mx-continuity/billing-return.html?state=cancelled'
 )) ON CONFLICT(invoice_id) DO NOTHING;
 SELECT * INTO c FROM public.veil_setup_checkouts WHERE invoice_id=i.id FOR UPDATE;
 IF (c.stripe_session_id IS NULL AND c.created_at < now()-interval '23 hours') OR c.status NOT IN ('prepared','open') THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='checkout_requires_review';
 END IF;
 IF c.parameters->'line_items'->0->>'price' IS DISTINCT FROM p_price_id THEN
   RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='checkout_price_conflict';
 END IF;
 RETURN jsonb_build_object('id',c.id,'parameters',c.parameters,'session_url',c.session_url);
END;
$function$
;
CREATE OR REPLACE FUNCTION public.veil_bind_setup_checkout(p_id uuid, p_session jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.veil_setup_checkouts%rowtype;
begin
  select * into c from public.veil_setup_checkouts where id=p_id for update;
  if not found or (c.stripe_session_id is not null and c.stripe_session_id<>p_session->>'id') then
    raise exception using errcode='22023',message='checkout_conflict';
  end if;
  if c.status not in ('prepared','open') or p_session->>'status' is distinct from 'open'
    or p_session->>'payment_status' is distinct from 'unpaid'
    or (p_session->>'expires_at')::bigint <= extract(epoch from now())
    or p_session->>'expires_at' is null
    or p_session->'metadata'->>'mx_attempt' is distinct from c.parameters->'metadata'->>'mx_attempt'
    or p_session->'livemode' is distinct from 'false'::jsonb or p_session->>'mode' is distinct from 'payment'
    or p_session->>'client_reference_id' is distinct from c.id::text
    or p_session->>'currency' is distinct from 'usd' or (p_session->>'amount_total')::bigint is distinct from (select vi.amount_cents from public.veil_invoices vi where vi.id=c.invoice_id)
    or coalesce(p_session->>'id','') !~ '^cs_test_' or coalesce(p_session->>'url','') !~ '^https://checkout[.]stripe[.]com/' then
    raise exception using errcode='22023',message='processor_response_mismatch';
  end if;
  update public.veil_setup_checkouts set stripe_session_id=p_session->>'id',session_url=p_session->>'url',
    status=case when status='prepared' then 'open' else status end where id=c.id;
  return jsonb_build_object('ok',true,'url',p_session->>'url');
end;
$function$
;
CREATE OR REPLACE FUNCTION public.veil_record_setup_event(p_event jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  o jsonb:=p_event->'object';
  t text:=p_event->>'type';
  c public.veil_setup_checkouts%rowtype;
  i public.veil_invoices%rowtype;
  v_event text;
begin
  if p_event->'livemode' is distinct from 'false'::jsonb or coalesce(p_event->>'id','') !~ '^evt_[A-Za-z0-9_]+$' then
    raise exception using errcode='22023',message='invalid_test_event';
  end if;
  insert into public.veil_setup_payment_events(stripe_event_id,event_type,receipt)
    values(p_event->>'id',t,p_event) on conflict do nothing returning stripe_event_id into v_event;
  if v_event is null then return jsonb_build_object('ok',true,'replayed',true); end if;
  if t like 'checkout.session.%' then
    select * into c from public.veil_setup_checkouts where stripe_session_id=o->>'id';
    if not found then
      if exists(select 1 from app_private.mx_expired_setup_history where stripe_session_id=o->>'id') then
        update public.veil_setup_payment_events set status='review',review_reason='retired_checkout_event' where stripe_event_id=v_event;
        return jsonb_build_object('ok',true,'review',true);
      end if;
      if exists(select 1 from public.veil_setup_checkouts where id::text=o->>'client_reference_id' and stripe_session_id is null) then
        raise exception using errcode='40001',message='checkout_binding_pending';
      end if;
      update public.veil_setup_payment_events set status='ignored' where stripe_event_id=v_event;
      return jsonb_build_object('ok',true);
    end if;
    select * into i from public.veil_invoices where id=c.invoice_id for update;
    select * into c from public.veil_setup_checkouts where id=c.id for update;
    if c.stripe_session_id is distinct from o->>'id' then
      update public.veil_setup_payment_events set status='review',review_reason='retired_checkout_event' where stripe_event_id=v_event;
      return jsonb_build_object('ok',true,'review',true);
    end if;
    if o->>'mode' is distinct from 'payment' or o->>'client_reference_id' is distinct from c.id::text
      or o->>'currency' is distinct from i.currency or (o->>'amount_total')::bigint is distinct from i.amount_cents then
      update public.veil_setup_payment_events set status='review',review_reason='amount_or_reference_mismatch' where stripe_event_id=v_event;
      return jsonb_build_object('ok',true,'review',true);
    end if;
    if t='checkout.session.async_payment_failed' then
      update public.veil_setup_checkouts set status='failed' where id=c.id and status in ('prepared','open');
    elsif t in ('checkout.session.completed','checkout.session.async_payment_succeeded') and o->>'payment_status'='paid' then
      if i.status not in ('open','paid') or coalesce(o->>'payment_intent','') !~ '^pi_[A-Za-z0-9_]+'
        or exists(select 1 from public.veil_setup_payment_events where status='review' and receipt->'object'->>'payment_intent'=o->>'payment_intent') then
        update public.veil_setup_payment_events set status='review',review_reason='payment_state_requires_review' where stripe_event_id=v_event;
        update public.veil_setup_checkouts set status='review' where id=c.id;
        return jsonb_build_object('ok',true,'review',true);
      end if;
      update public.veil_invoices set status='paid',processor='stripe',paid_at=coalesce(paid_at,now()) where id=i.id;
      update public.veil_setup_checkouts set status='paid',payment_intent=o->>'payment_intent' where id=c.id;
    end if;
    update public.veil_setup_payment_events set status='applied' where stripe_event_id=v_event;
  elsif t in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created') then
    -- Keep a durable review item even if a risk event arrives before its Checkout event.
    update public.veil_setup_payment_events set status='review',review_reason='operator_reconciliation_required' where stripe_event_id=v_event;
    select * into c from public.veil_setup_checkouts where payment_intent=o->>'payment_intent';
    if found then
      select * into i from public.veil_invoices where id=c.invoice_id for update;
      update public.veil_setup_checkouts set status='review' where id=c.id;
      if t='charge.refunded' and o->>'currency'=i.currency and (o->>'amount_refunded')::bigint >=i.amount_cents then
        update public.veil_invoices set status='refunded' where id=c.invoice_id and status='paid';
      end if;
    end if;
  else
    update public.veil_setup_payment_events set status='ignored' where stripe_event_id=v_event;
  end if;
  return jsonb_build_object('ok',true);
end;
$function$
;
create or replace function public.veil_recover_expired_setup_checkout(p_id uuid,p_user_id uuid,p_session jsonb)
returns jsonb language plpgsql set search_path to '' as $function$
declare i public.veil_invoices%rowtype; c public.veil_setup_checkouts%rowtype; v_invoice uuid; v_attempt uuid:=gen_random_uuid(); v_params jsonb;
begin
 select invoice_id into v_invoice from public.veil_setup_checkouts where id=p_id;
 if not found then raise exception using errcode='22023',message='checkout_requires_review'; end if;
 select * into i from public.veil_invoices where id=v_invoice for update;
 select * into c from public.veil_setup_checkouts where id=p_id for update;
 if i.status is distinct from 'open' or i.currency is distinct from 'usd' or i.amount_cents not in (8900,19900,40000)
 or c.test_only is distinct from true or c.status is distinct from 'open' or c.payment_intent is not null
 or not exists(select 1 from public.veil_client_users where client_id=i.client_id and user_id=p_user_id and active=true)
 or c.stripe_session_id is distinct from p_session->>'id' or c.stripe_session_id is null
 or p_session->>'id' !~ '^cs_test_[A-Za-z0-9]+$'
 or p_session->'livemode' is distinct from 'false'::jsonb
 or p_session->>'status' is distinct from 'expired' or p_session->>'payment_status' is distinct from 'unpaid'
 or p_session->'payment_intent' is distinct from 'null'::jsonb
 or p_session->>'mode' is distinct from 'payment' or p_session->>'client_reference_id' is distinct from p_id::text
 or p_session->>'currency' is distinct from 'usd' or (p_session->>'amount_total')::bigint is distinct from i.amount_cents::bigint
 or p_session->>'expires_at' is null or (p_session->>'expires_at')::bigint > extract(epoch from now())
 or c.parameters->'line_items'->0->>'price' is distinct from (case i.amount_cents when 8900 then 'price_1UXffR2MIL5NQl5ifCTRYHC9' when 19900 then 'price_1UXffV2MIL5NQl5iOOQ3HHNJ' when 40000 then 'price_1UXffY2MIL5NQl5ifWy6YnaF' end)
 or exists(select 1 from public.veil_setup_payment_events where receipt->'object'->>'id'=c.stripe_session_id and (status='review' or receipt->'object'->>'payment_status'='paid'))
 then raise exception using errcode='22023',message='checkout_requires_review'; end if;
 insert into app_private.mx_expired_setup_history(stripe_session_id,checkout_id,expired_at,attempt_token)
 values(c.stripe_session_id,c.id,to_timestamp((p_session->>'expires_at')::bigint),v_attempt);
 v_params:=(c.parameters-'payment_method_types')||jsonb_build_object(
 'allowed_payment_method_types',jsonb_build_array('card'),
 'metadata',coalesce(c.parameters->'metadata','{}'::jsonb)||jsonb_build_object('mx_attempt',v_attempt::text,'test_only','true'));
 update public.veil_setup_checkouts set stripe_session_id=null,session_url=null,status='prepared',created_at=now(),parameters=v_params where id=c.id;
 return jsonb_build_object('id',c.id,'parameters',v_params,'session_url',null);
end;
$function$;
revoke execute on function public.veil_recover_expired_setup_checkout(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.veil_recover_expired_setup_checkout(uuid,uuid,jsonb) to service_role;
