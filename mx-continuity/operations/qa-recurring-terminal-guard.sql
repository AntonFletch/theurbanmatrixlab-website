-- Reject a recurring checkout once signed events have arrived. Sandbox only.
BEGIN;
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
 -- Once a signed recurring event exists, never reopen checkout; require explicit review.
 if exists(select 1 from app_private.mx_stripe_qa_subscription_events e where e.qa_reference=a.qa_reference) then raise exception 'recurring_checkout_requires_review';end if;
 return spec||jsonb_build_object('customer_id',a.customer_id,'session_id',a.session_id);
end;$function$
;
COMMIT;
