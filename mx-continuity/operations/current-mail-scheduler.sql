-- Stage a disabled mail dispatch schedule; no credentials or live activation.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.mx_dispatch_current_mail()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE credential text; request_id bigint;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.veil_businesses WHERE public_label='MX Continuity' AND status='live' AND lower(support_email)='theurbanmatrixlab@outlook.com') THEN RETURN jsonb_build_object('dispatched',false,'reason','prelaunch_or_owner_mismatch'); END IF;
 IF NOT EXISTS(SELECT 1 FROM cron.job WHERE jobname='mx-continuity-current-mail' AND active) THEN RETURN jsonb_build_object('dispatched',false,'reason','schedule_disabled'); END IF;
 IF NOT pg_try_advisory_xact_lock(428019,3) THEN RETURN jsonb_build_object('dispatched',false,'reason','dispatch_busy'); END IF;
 IF NOT (EXISTS(SELECT 1 FROM app_private.mx_project_alert_queue WHERE status='queued' AND available_at<=now() AND attempts<3) OR EXISTS(SELECT 1 FROM app_private.mx_support_alert_queue WHERE status='queued' AND available_at<=now() AND attempts<3) OR (EXISTS(SELECT 1 FROM app_private.mx_customer_receipt_settings WHERE singleton AND enabled) AND EXISTS(SELECT 1 FROM app_private.mx_customer_receipt_queue WHERE status='queued' AND available_at<=now() AND attempts<3))) THEN RETURN jsonb_build_object('dispatched',false,'reason','queue_empty'); END IF;
 SELECT decrypted_secret INTO credential FROM vault.decrypted_secrets WHERE name='mxc_current_mail_scheduler_apikey';
 IF credential IS NULL OR credential !~ '^sb_secret_[A-Za-z0-9_-]+$' THEN RETURN jsonb_build_object('dispatched',false,'reason','scheduler_credential_missing'); END IF;
 SELECT net.http_post('https://xdaxbueyftyljsrhabpx.supabase.co/functions/v1/mx-current-mail',body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','apikey',credential),timeout_milliseconds:=60000) INTO request_id;
 RETURN jsonb_build_object('dispatched',true,'request_id',request_id);
END;$function$
;
REVOKE ALL ON FUNCTION app_private.mx_dispatch_current_mail() FROM PUBLIC,anon,authenticated,service_role;
DO $j$ DECLARE j bigint;BEGIN
 IF EXISTS(SELECT 1 FROM cron.job WHERE jobname='mx-continuity-current-mail') THEN RAISE EXCEPTION 'mail_scheduler_exists'; END IF;
 SELECT cron.schedule('mx-continuity-current-mail','*/2 * * * *','SELECT app_private.mx_dispatch_current_mail();') INTO j;
 PERFORM cron.alter_job(j,active:=false);
END;$j$;
COMMIT;
