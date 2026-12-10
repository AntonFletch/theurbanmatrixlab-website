-- Private same-database recovery only. Off-site disaster recovery is a separate gate.
CREATE OR REPLACE FUNCTION app_private.mx_take_recovery_snapshot()
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 tbl text;
 data_rows jsonb;
 document jsonb := jsonb_build_object('schema_version','mx-continuity-v11','created_at',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),'tables','{}'::jsonb);
 counts jsonb := '{}'::jsonb;
 new_id uuid;
begin
 foreach tbl in array array[
  'mx_ops_monitor_targets','mx_ops_inspections','mx_ops_checkup_tracker',
  'mx_ops_ticket_tracker','mx_ops_check_comments','mx_client_inquiries',
  'mx_project_inquiries','veil_support_tickets',
  'mx_company_calendar_events','mx_live_rooms','mx_live_room_members','mx_live_messages',
  'mx_ops_scheduler_runs','app_private.mx_live_zoom_links',
  'app_private.mx_project_alert_queue','app_private.mx_support_alert_queue',
  'app_private.mx_customer_receipt_queue','app_private.mx_customer_receipt_settings',
  'veil_clients','veil_client_users','veil_projects','veil_project_steps','veil_invoices','veil_payments','veil_setup_checkouts','veil_setup_payment_events',
  'veil_service_catalog','app_private.mx_invoice_draft_records',
  'app_private.mx_qa_orders','app_private.mx_qa_recurring_authorizations',
  'app_private.mx_stripe_qa_subscription_registry','app_private.mx_stripe_qa_subscription_events',
  'app_private.mx_qa_combined_checkouts','app_private.mx_qa_combined_events',
  'app_private.mx_qa_recurring_checkout_attempts'
 ] loop
   if left(tbl,12)='app_private.' then
     execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from app_private.%I t',substr(tbl,13)) into data_rows;
   else
     execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t',tbl) into data_rows;
   end if;
   document := jsonb_set(document,array['tables',tbl],data_rows,true);
   counts := counts || jsonb_build_object(tbl,jsonb_array_length(data_rows));
 end loop;
 insert into app_private.mx_recovery_snapshots(schema_version,payload,row_counts,sha256)
 values ('mx-continuity-v11',document,counts,encode(extensions.digest(convert_to(document::text,'UTF8'),'sha256'),'hex'))
 returning id into new_id;
 delete from app_private.mx_recovery_snapshots where created_at < now()-interval '14 days' and id <> new_id;
 return new_id;
end;
$function$
;
