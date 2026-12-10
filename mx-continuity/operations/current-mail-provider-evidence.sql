-- Retain provider acceptance IDs for inquiry acknowledgments and project alerts.
-- Provider acceptance is not proof of inbox delivery. No activation or send.
BEGIN;
ALTER TABLE app_private.mx_customer_receipt_queue ADD COLUMN provider_message_id text CHECK(provider_message_id IS NULL OR length(provider_message_id) BETWEEN 1 AND 200);
ALTER TABLE app_private.mx_project_alert_queue ADD COLUMN provider_message_id text CHECK(provider_message_id IS NULL OR length(provider_message_id) BETWEEN 1 AND 200);
CREATE OR REPLACE FUNCTION public.mx_finish_current_mail(p_kind text, p_id uuid, p_lease uuid, p_accepted boolean, p_provider_id text, p_error text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE n integer; err text;
BEGIN
 IF p_accepted IS NULL OR p_lease IS NULL OR (p_accepted AND coalesce(length(p_provider_id),0) NOT BETWEEN 1 AND 200) THEN RAISE EXCEPTION 'invalid_mail_result'; END IF;
 err:=CASE WHEN p_accepted THEN NULL ELSE left(coalesce(p_error,'provider_review_required'),100) END;
 IF p_kind='receipt' THEN UPDATE app_private.mx_customer_receipt_queue SET status=CASE WHEN p_accepted THEN 'submitted' ELSE 'failed' END,submitted_at=CASE WHEN p_accepted THEN now() ELSE NULL END,provider_message_id=CASE WHEN p_accepted THEN p_provider_id ELSE NULL END,last_error_code=err,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE inquiry_id=p_id AND status='sending' AND lease_token=p_lease;
 ELSIF p_kind='project' THEN UPDATE app_private.mx_project_alert_queue SET status=CASE WHEN p_accepted THEN 'sent' ELSE 'failed' END,sent_at=CASE WHEN p_accepted THEN now() ELSE NULL END,provider_message_id=CASE WHEN p_accepted THEN p_provider_id ELSE NULL END,last_error_code=err,lease_token=NULL,lease_until=NULL WHERE inquiry_id=p_id AND status='sending' AND lease_token=p_lease;
 ELSIF p_kind='support' THEN UPDATE app_private.mx_support_alert_queue SET status=CASE WHEN p_accepted THEN 'sent' ELSE 'failed' END,sent_at=CASE WHEN p_accepted THEN now() ELSE NULL END,provider_message_id=CASE WHEN p_accepted THEN p_provider_id ELSE NULL END,last_error_code=err,lease_token=NULL,lease_until=NULL WHERE ticket_id=p_id AND status='sending' AND lease_token=p_lease;
 ELSE RAISE EXCEPTION 'invalid_mail_kind'; END IF;
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n=1;
END;$function$
;
COMMIT;
