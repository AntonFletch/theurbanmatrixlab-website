-- Fixed synthetic go-live fixture; never a live service start or Stripe mandate.
CREATE FUNCTION app_private.mx_qa_my_recurring_options(p_order_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE o app_private.mx_qa_orders%ROWTYPE; output jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(app_private.mx_qa_my_orders()) x WHERE x->>'order_id'=p_order_id::text AND x->>'accepted'='true' AND x->>'invoice_status'='paid') THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='paid_qa_order_required'; END IF;
 SELECT * INTO STRICT o FROM app_private.mx_qa_orders WHERE id=p_order_id AND accepted_by=auth.uid() AND scope_reference LIKE 'QA-MXC-COMBINED-DEC08-%';
 SELECT coalesce(jsonb_agg(jsonb_build_object('service_code',l->>'code','name',l->>'name','amount_cents',(l->>'line_total_cents')::int,'go_live_date','2026-12-08','first_charge_date','2027-01-07','terms_version',o.terms_version,'accepted',a.id IS NOT NULL,'test_only',true) ORDER BY l->>'code'),'[]'::jsonb)
 INTO output FROM jsonb_array_elements(o.manifest->'monthly_lines') l LEFT JOIN app_private.mx_qa_recurring_authorizations a ON a.order_id=o.id AND a.service_code=l->>'code' AND a.accepted_by=auth.uid()
 WHERE l->>'pricing_kind'='recurring';
 RETURN output;
END;$fn$;
CREATE FUNCTION public.mx_qa_my_recurring_options(p_order_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT app_private.mx_qa_my_recurring_options(p_order_id) $fn$;
CREATE FUNCTION public.mx_qa_authorize_my_recurring(p_order_id uuid,p_service_code text,p_expected_amount integer,p_terms_version text,p_affirmative boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(app_private.mx_qa_my_recurring_options(p_order_id)) x WHERE x->>'service_code'=p_service_code AND (x->>'amount_cents')::int=p_expected_amount AND x->>'terms_version'=p_terms_version) THEN RAISE EXCEPTION 'qa_recurring_option_mismatch'; END IF;
 RETURN app_private.mx_authorize_qa_recurring(p_order_id,p_service_code,p_expected_amount,'2026-12-08','2027-01-07','QA-MXC-GOLIVE-DEC08-FIXTURE',p_terms_version,p_affirmative);
END;$fn$;
REVOKE ALL ON FUNCTION app_private.mx_qa_my_recurring_options(uuid),public.mx_qa_my_recurring_options(uuid),public.mx_qa_authorize_my_recurring(uuid,text,integer,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION app_private.mx_qa_my_recurring_options(uuid),public.mx_qa_my_recurring_options(uuid),public.mx_qa_authorize_my_recurring(uuid,text,integer,text,boolean) TO authenticated;
