-- Service-role-only delivery of current MX Continuity queues. No prelaunch sends.
CREATE FUNCTION public.mx_claim_current_mail(p_kind text) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE result jsonb; owner_email text;
BEGIN
 SELECT lower(support_email) INTO owner_email FROM public.veil_businesses WHERE public_label='MX Continuity' AND status='live';
 IF owner_email IS DISTINCT FROM 'theurbanmatrixlab@outlook.com' THEN RETURN NULL; END IF;
 -- Expired leases are ambiguous sends: stop for manual review, never blindly resend.
 IF p_kind='receipt' THEN
  IF NOT EXISTS(SELECT 1 FROM app_private.mx_customer_receipt_settings WHERE singleton AND enabled) THEN RETURN NULL; END IF;
  UPDATE app_private.mx_customer_receipt_queue SET status='failed',lease_token=NULL,lease_until=NULL,last_error_code='lease_expired_review',updated_at=now() WHERE status='sending' AND lease_until<now();
  WITH candidate AS (
   SELECT q.inquiry_id FROM app_private.mx_customer_receipt_queue q JOIN public.mx_project_inquiries i ON i.id=q.inquiry_id
   JOIN app_private.mx_customer_receipt_settings s ON s.singleton AND s.enabled AND i.created_at>=s.enabled_at
   WHERE q.status='queued' AND q.available_at<=now() AND q.attempts<3 AND NOT i.is_test AND i.source='website' AND i.contact_consent AND i.consent_version='contact-v1'
   ORDER BY q.created_at LIMIT 1 FOR UPDATE OF q SKIP LOCKED
  ), claimed AS (UPDATE app_private.mx_customer_receipt_queue q SET status='sending',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',updated_at=now() FROM candidate c WHERE q.inquiry_id=c.inquiry_id RETURNING q.inquiry_id,q.lease_token)
  SELECT jsonb_build_object('kind',p_kind,'id',c.inquiry_id,'lease_token',c.lease_token,'email',i.contact_email,'contact_name',i.contact_name,'owner_email',owner_email) INTO result FROM claimed c JOIN public.mx_project_inquiries i ON i.id=c.inquiry_id;
 ELSIF p_kind='project' THEN
  UPDATE app_private.mx_project_alert_queue SET status='failed',lease_token=NULL,lease_until=NULL,last_error_code='lease_expired_review' WHERE status='sending' AND lease_until<now();
  WITH candidate AS (SELECT q.inquiry_id FROM app_private.mx_project_alert_queue q JOIN public.mx_project_inquiries i ON i.id=q.inquiry_id WHERE q.status='queued' AND q.available_at<=now() AND q.attempts<3 AND NOT i.is_test AND i.source='website' ORDER BY q.created_at LIMIT 1 FOR UPDATE OF q SKIP LOCKED),
  claimed AS (UPDATE app_private.mx_project_alert_queue q SET status='sending',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes' FROM candidate c WHERE q.inquiry_id=c.inquiry_id RETURNING q.inquiry_id,q.lease_token)
  SELECT jsonb_build_object('kind',p_kind,'id',c.inquiry_id,'lease_token',c.lease_token,'owner_email',owner_email) INTO result FROM claimed c;
 ELSIF p_kind='support' THEN
  UPDATE app_private.mx_support_alert_queue SET status='failed',lease_token=NULL,lease_until=NULL,last_error_code='lease_expired_review' WHERE status='sending' AND lease_until<now();
  WITH candidate AS (SELECT q.ticket_id FROM app_private.mx_support_alert_queue q JOIN public.veil_support_tickets t ON t.id=q.ticket_id WHERE q.status='queued' AND q.available_at<=now() AND q.attempts<3 AND t.category='support' AND t.source IN ('public_web','client_portal') AND t.requester_email NOT ILIKE '%@example.invalid' AND t.requester_email NOT ILIKE 'qa-%' ORDER BY q.created_at LIMIT 1 FOR UPDATE OF q SKIP LOCKED),
  claimed AS (UPDATE app_private.mx_support_alert_queue q SET status='sending',attempts=attempts+1,lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes' FROM candidate c WHERE q.ticket_id=c.ticket_id RETURNING q.ticket_id,q.lease_token)
  SELECT jsonb_build_object('kind',p_kind,'id',c.ticket_id,'lease_token',c.lease_token,'owner_email',owner_email) INTO result FROM claimed c;
 ELSE RAISE EXCEPTION 'invalid_mail_kind';
 END IF;
 RETURN result;
END;$fn$;
CREATE FUNCTION public.mx_finish_current_mail(p_kind text,p_id uuid,p_lease uuid,p_accepted boolean,p_provider_id text,p_error text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE n integer; err text;
BEGIN
 IF p_accepted IS NULL OR p_lease IS NULL OR (p_accepted AND coalesce(length(p_provider_id),0) NOT BETWEEN 1 AND 200) THEN RAISE EXCEPTION 'invalid_mail_result'; END IF;
 err:=CASE WHEN p_accepted THEN NULL ELSE left(coalesce(p_error,'provider_review_required'),100) END;
 IF p_kind='receipt' THEN UPDATE app_private.mx_customer_receipt_queue SET status=CASE WHEN p_accepted THEN 'submitted' ELSE 'failed' END,submitted_at=CASE WHEN p_accepted THEN now() ELSE NULL END,last_error_code=err,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE inquiry_id=p_id AND status='sending' AND lease_token=p_lease;
 ELSIF p_kind='project' THEN UPDATE app_private.mx_project_alert_queue SET status=CASE WHEN p_accepted THEN 'sent' ELSE 'failed' END,sent_at=CASE WHEN p_accepted THEN now() ELSE NULL END,last_error_code=err,lease_token=NULL,lease_until=NULL WHERE inquiry_id=p_id AND status='sending' AND lease_token=p_lease;
 ELSIF p_kind='support' THEN UPDATE app_private.mx_support_alert_queue SET status=CASE WHEN p_accepted THEN 'sent' ELSE 'failed' END,sent_at=CASE WHEN p_accepted THEN now() ELSE NULL END,provider_message_id=CASE WHEN p_accepted THEN p_provider_id ELSE NULL END,last_error_code=err,lease_token=NULL,lease_until=NULL WHERE ticket_id=p_id AND status='sending' AND lease_token=p_lease;
 ELSE RAISE EXCEPTION 'invalid_mail_kind'; END IF;
 GET DIAGNOSTICS n=ROW_COUNT;RETURN n=1;
END;$fn$;
REVOKE ALL ON FUNCTION public.mx_claim_current_mail(text),public.mx_finish_current_mail(text,uuid,uuid,boolean,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_claim_current_mail(text),public.mx_finish_current_mail(text,uuid,uuid,boolean,text,text) TO service_role;
GRANT SELECT,UPDATE ON app_private.mx_customer_receipt_queue,app_private.mx_project_alert_queue,app_private.mx_support_alert_queue TO service_role;
GRANT SELECT ON app_private.mx_customer_receipt_settings TO service_role;
