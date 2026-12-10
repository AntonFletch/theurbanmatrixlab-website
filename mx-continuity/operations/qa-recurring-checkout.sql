-- QA only: separate consent + paid synthetic setup required. No live subscriptions.
CREATE TABLE app_private.mx_qa_recurring_checkout_attempts(
 order_id uuid PRIMARY KEY REFERENCES app_private.mx_qa_orders(id) ON DELETE RESTRICT,
 user_id uuid NOT NULL, spec jsonb NOT NULL, qa_reference text NOT NULL UNIQUE CHECK(qa_reference ~ '^MXC-[0-9]{8}-RECURRING-[A-Z0-9]{1,40}$'),
 monthly_cents integer NOT NULL CHECK(monthly_cents>0), customer_id text UNIQUE CHECK(customer_id IS NULL OR customer_id ~ '^cus_[A-Za-z0-9]+$'),
 session_id text UNIQUE CHECK(session_id IS NULL OR session_id ~ '^cs_test_[A-Za-z0-9]+$'), created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app_private.mx_qa_recurring_checkout_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.mx_qa_recurring_checkout_attempts FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON app_private.mx_qa_recurring_checkout_attempts TO service_role;
GRANT SELECT ON app_private.mx_qa_recurring_authorizations TO service_role;
GRANT INSERT ON app_private.mx_stripe_qa_subscription_registry TO service_role;
CREATE OR REPLACE FUNCTION public.mx_reserve_qa_recurring_checkout(p_order_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o app_private.mx_qa_orders%rowtype; a app_private.mx_qa_recurring_checkout_attempts%rowtype; items jsonb; n integer; total integer; spec jsonb; ref text;
begin
 select q.* into o from app_private.mx_qa_orders q join app_private.mx_invoice_draft_records d on d.id=q.draft_id and d.is_test
 join app_private.mx_qa_combined_checkouts b on b.order_id=q.id and b.state='paid' and b.user_id=p_user_id and b.payment_intent_id is not null
 join public.veil_invoices i on i.id=q.invoice_id and i.status='paid' and i.processor='stripe_test_combined'
 join public.veil_clients c on c.id=q.client_id and c.client_code='QA-MXC-20261207-PORTAL' and c.business_name like 'SANDBOX QA ONLY%'
 where q.id=p_order_id and q.accepted_by=p_user_id and q.accepted_at is not null and q.scope_reference like 'QA-MXC-COMBINED-DEC08-%'
 and exists(select 1 from public.veil_client_users u where u.client_id=c.id and u.user_id=p_user_id and u.active);
 if not found then raise exception 'paid_qa_order_required'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('code',l->>'code','price_id',c.scope_limits->>'stripe_test_price_id','quantity',(l->>'quantity')::int,'unit_cents',c.recurring_cents,'line_cents',r.amount_cents) order by l->>'code'),'[]'::jsonb),count(*),coalesce(sum(r.amount_cents),0)
 into items,n,total
 from jsonb_array_elements(o.manifest->'monthly_lines') l
 join public.veil_service_catalog c on c.code=l->>'code' and c.kind='recurring' and c.billing_interval='month' and c.scope_limits->>'stripe_price_mode'='test' and coalesce(c.scope_limits->>'stripe_test_price_id','') ~ '^price_[A-Za-z0-9]+$'
 join app_private.mx_qa_recurring_authorizations r on r.order_id=o.id and r.service_code=c.code and r.accepted_by=p_user_id and r.terms_version=o.terms_version and r.frequency='month'
 where l->>'pricing_kind'='recurring' and c.recurring_cents=(l->>'unit_cents')::int and (l->>'quantity')::int between 1 and 100
 and c.recurring_cents*(l->>'quantity')::int=(l->>'line_total_cents')::int and r.amount_cents=(l->>'line_total_cents')::int
 and r.go_live_date='2026-12-08' and r.first_charge_date='2027-01-07' and r.go_live_reference='QA-MXC-GOLIVE-DEC08-FIXTURE'
 and c.code in ('matrix-continuity-basic-25','matrix-continuity-business-49','matrix-continuity-care-89','mx-addon-monthly-add-on-check-in');
 if n<>jsonb_array_length(o.manifest->'monthly_lines') or n not between 1 and 2 or total<=0 then raise exception 'separate_monthly_consent_required';end if;
 ref:='MXC-20261209-RECURRING-'||upper(replace(o.id::text,'-',''));
 spec:=jsonb_build_object('order_id',o.id,'qa_reference',ref,'items',items,'monthly_cents',total,'trial_end',1799337600,'currency','usd','test_only',true);
 insert into app_private.mx_qa_recurring_checkout_attempts(order_id,user_id,spec,qa_reference,monthly_cents) values(o.id,p_user_id,spec,ref,total) on conflict(order_id) do nothing;
 select * into strict a from app_private.mx_qa_recurring_checkout_attempts where order_id=o.id for update;
 if a.user_id<>p_user_id or a.spec is distinct from spec or a.qa_reference<>ref or a.monthly_cents<>total or (a.session_id is null and a.created_at<now()-interval '20 minutes') then raise exception 'recurring_checkout_requires_review';end if;
 return spec||jsonb_build_object('customer_id',a.customer_id,'session_id',a.session_id);
end;$function$
;
CREATE OR REPLACE FUNCTION public.mx_bind_qa_recurring_customer(p_order_id uuid, p_customer jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a app_private.mx_qa_recurring_checkout_attempts%rowtype; cid text;
begin
 select * into strict a from app_private.mx_qa_recurring_checkout_attempts where order_id=p_order_id for update;
 cid:=p_customer->>'id';
 if coalesce(cid,'') !~ '^cus_[A-Za-z0-9]+$' or p_customer->'livemode' is distinct from 'false'::jsonb or p_customer->>'qa_reference' is distinct from a.qa_reference or p_customer->>'test_only' is distinct from 'true' or (a.customer_id is not null and a.customer_id<>cid) then raise exception 'qa_customer_mismatch';end if;
 insert into app_private.mx_stripe_qa_subscription_registry(qa_reference,stripe_customer_id,expected_monthly_cents) values(a.qa_reference,cid,a.monthly_cents) on conflict(qa_reference) do nothing;
 if not exists(select 1 from app_private.mx_stripe_qa_subscription_registry where qa_reference=a.qa_reference and stripe_customer_id=cid and expected_monthly_cents=a.monthly_cents) then raise exception 'qa_registry_conflict';end if;
 update app_private.mx_qa_recurring_checkout_attempts set customer_id=cid where order_id=p_order_id;
 return jsonb_build_object('ok',true,'customer_id',cid);
end;$function$
;
CREATE OR REPLACE FUNCTION public.mx_bind_qa_recurring_session(p_order_id uuid, p_session jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a app_private.mx_qa_recurring_checkout_attempts%rowtype; sid text;
begin
 select * into strict a from app_private.mx_qa_recurring_checkout_attempts where order_id=p_order_id for update; sid:=p_session->>'id';
 if a.customer_id is null or p_session->>'customer' is distinct from a.customer_id or p_session->'livemode' is distinct from 'false'::jsonb or p_session->>'mode' is distinct from 'subscription' or p_session->>'currency' is distinct from 'usd' or p_session->>'client_reference_id' is distinct from p_order_id::text or p_session->>'qa_reference' is distinct from a.qa_reference or p_session->>'status' is distinct from 'open' or p_session->>'amount_total' is distinct from '0' or coalesce(sid,'') !~ '^cs_test_[A-Za-z0-9]+$' or (a.session_id is not null and a.session_id<>sid) then raise exception 'qa_session_mismatch';end if;
 update app_private.mx_qa_recurring_checkout_attempts set session_id=sid where order_id=p_order_id;return jsonb_build_object('ok',true,'session_id',sid);
end;$function$
;
REVOKE ALL ON FUNCTION public.mx_reserve_qa_recurring_checkout(uuid,uuid),public.mx_bind_qa_recurring_customer(uuid,jsonb),public.mx_bind_qa_recurring_session(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_reserve_qa_recurring_checkout(uuid,uuid),public.mx_bind_qa_recurring_customer(uuid,jsonb),public.mx_bind_qa_recurring_session(uuid,jsonb) TO service_role;
