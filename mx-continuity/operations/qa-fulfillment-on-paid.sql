-- QA only. Existing invoice payment transaction generates paused QA fulfillment steps.
-- No public checkout, real work or subscription activation.
CREATE OR REPLACE FUNCTION app_private.mx_qa_create_fulfillment_on_paid()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o app_private.mx_qa_orders%rowtype; a app_private.mx_qa_combined_checkouts%rowtype; line jsonb; c public.veil_service_catalog%rowtype; w jsonb; stage text; n integer:=0; label_name text; notes_text text; expected integer:=0;
begin
 if new.processor is distinct from 'stripe_test_combined' or new.status is distinct from 'paid' or old.status='paid' then return new; end if;
 select * into strict a from app_private.mx_qa_combined_checkouts where invoice_id=new.id and state='paid' and payment_intent_id is not null and session_id like 'cs_test_%';
 select q.* into strict o from app_private.mx_qa_orders q join app_private.mx_invoice_draft_records d on d.id=q.draft_id and d.is_test join public.veil_clients v on v.id=q.client_id and v.client_code='QA-MXC-20261207-PORTAL' and v.business_name like 'SANDBOX QA ONLY%' where q.id=a.order_id and q.invoice_id=new.id and q.client_id=new.client_id and q.setup_due_cents=new.amount_cents and q.accepted_at is not null and q.accepted_by=a.user_id;
 if new.currency<>'usd' or a.amount_cents<>new.amount_cents or o.manifest->>'promotion_pending'<>'false' then raise exception 'qa_fulfillment_invoice_mismatch'; end if;
 insert into public.veil_projects(id,client_id,name,package_name,status) values(o.id,o.client_id,'SANDBOX QA ONLY — combined order '||o.id::text, 'QA combined fulfillment','paused') on conflict(id) do nothing;
 if not exists(select 1 from public.veil_projects where id=o.id and client_id=o.client_id and name='SANDBOX QA ONLY — combined order '||o.id::text and package_name='QA combined fulfillment') then raise exception 'qa_fulfillment_project_collision'; end if;
 for line in select value from jsonb_array_elements(o.manifest->'setup_lines') where value->>'code' like 'mx-addon-%' loop
  select * into strict c from public.veil_service_catalog where code=line->>'code' and scope_limits->>'mx_continuity_addon'='true' and scope_limits->>'checkout_allowed'='false' and not active and scope_limits->>'pricing_kind'='fixed' and setup_cents=(line->>'unit_cents')::integer;
  w:=c.scope_limits->'fulfillment_workflow';
  if w->>'version' is distinct from 'mxc-fulfillment-v1' or jsonb_array_length(c.deliverables)<1 or w->'project_stage_order' is distinct from '["scope_review","awaiting_materials","authorized","in_progress","quality_review","customer_review","delivered","closed"]'::jsonb then raise exception 'qa_fulfillment_template_missing'; end if;
  for stage in select jsonb_array_elements_text(w->'project_stage_order') loop
   n:=n+1;expected:=expected+1;
   label_name:=c.name||' — '||replace(stage,'_',' ');
   notes_text:=case stage when 'scope_review' then (w->>'approval_gate')||' Deliverables: '||c.deliverables::text when 'awaiting_materials' then (w->'customer_inputs')::text when 'authorized' then (w->>'approval_gate')||' '||(w->>'release_gate') when 'in_progress' then (w->'execution_steps')::text when 'quality_review' then (w->'quality_checks')::text when 'customer_review' then (w->>'revision_allowance') when 'delivered' then (w->>'delivery_gate') when 'closed' then (w->'evidence_required')::text||' Maintenance: '||(w->>'maintenance') end;
   insert into public.veil_project_steps(project_id,step_code,label,sort_order,status,notes) values(o.id,c.code||':'||stage,label_name,n,'pending','SANDBOX ONLY; do not perform real work. '||notes_text) on conflict(project_id,step_code) do nothing;
  end loop;
 end loop;
 if expected<1 or (select count(*) from public.veil_project_steps where project_id=o.id and step_code like 'mx-addon-%')<>expected then raise exception 'qa_fulfillment_incomplete'; end if;
 return new;
end;$function$

REVOKE ALL ON FUNCTION app_private.mx_qa_create_fulfillment_on_paid() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.mx_qa_create_fulfillment_on_paid() TO service_role;
CREATE TRIGGER mx_qa_create_fulfillment_on_paid AFTER UPDATE OF status ON public.veil_invoices FOR EACH ROW WHEN (((new.processor = 'stripe_test_combined'::text) AND (new.status = 'paid'::text) AND (old.status IS DISTINCT FROM new.status))) EXECUTE FUNCTION app_private.mx_qa_create_fulfillment_on_paid();
