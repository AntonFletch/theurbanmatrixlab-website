-- Immutable, owner-only nonpayable draft snapshots; not Stripe invoices.
CREATE TABLE app_private.mx_invoice_draft_records (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE,
 inquiry_id uuid NOT NULL REFERENCES public.mx_project_inquiries(id) ON DELETE RESTRICT,
 package_key text NOT NULL CHECK(package_key IN ('basic','business','continuity','custom')),
 addon_ids text[] NOT NULL CHECK(cardinality(addon_ids)<=19 AND array_position(addon_ids,NULL) IS NULL),
 website_count integer NOT NULL CHECK(website_count BETWEEN 1 AND 100),
 care_requested boolean NOT NULL,
 manifest jsonb NOT NULL CHECK(manifest->>'status'='draft_only' AND manifest->'payment_authorized'='false'::jsonb),
 is_test boolean NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app_private.mx_invoice_draft_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_private.mx_invoice_draft_records FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON app_private.mx_invoice_draft_records TO authenticated;
CREATE POLICY mx_draft_owner_read ON app_private.mx_invoice_draft_records FOR SELECT TO authenticated USING (app_private.veil_current_rank()=6);
CREATE POLICY mx_draft_owner_insert ON app_private.mx_invoice_draft_records FOR INSERT TO authenticated WITH CHECK (app_private.veil_current_rank()=6 AND created_by=auth.uid());
CREATE INDEX mx_invoice_drafts_inquiry_idx ON app_private.mx_invoice_draft_records(inquiry_id);
CREATE FUNCTION app_private.mx_validate_invoice_draft_record() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE inquiry record; expected_package text;
BEGIN
 IF auth.uid() IS NULL OR app_private.veil_current_rank()<>6 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner_required'; END IF;
 SELECT i.package_interest,i.is_test INTO inquiry FROM public.mx_project_inquiries i WHERE i.id=NEW.inquiry_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'inquiry_not_found'; END IF;
 expected_package:=CASE inquiry.package_interest WHEN 'Basic — $89 setup' THEN 'basic' WHEN 'Business — $199 setup' THEN 'business' WHEN 'Continuity — $400 setup' THEN 'continuity' WHEN 'Custom quote' THEN 'custom' END;
 IF NEW.package_key IS DISTINCT FROM expected_package THEN RAISE EXCEPTION 'inquiry_package_mismatch'; END IF;
 IF NEW.addon_ids IS NULL OR cardinality(NEW.addon_ids)>19 OR array_position(NEW.addon_ids,NULL) IS NOT NULL THEN RAISE EXCEPTION 'invalid_addons'; END IF;
 SELECT coalesce(array_agg(DISTINCT x ORDER BY x),ARRAY[]::text[]) INTO NEW.addon_ids FROM unnest(NEW.addon_ids) a(x);
 NEW.manifest:=public.mx_combined_invoice_draft(NEW.package_key,NEW.addon_ids,NEW.website_count,NEW.care_requested);
 NEW.created_by:=auth.uid(); NEW.is_test:=inquiry.is_test; NEW.created_at:=now();
 RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION app_private.mx_validate_invoice_draft_record() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER mx_validate_invoice_draft BEFORE INSERT ON app_private.mx_invoice_draft_records FOR EACH ROW EXECUTE FUNCTION app_private.mx_validate_invoice_draft_record();
CREATE FUNCTION public.mx_save_invoice_draft(p_request_id uuid,p_inquiry_id uuid,p_package text,p_addons text[],p_website_count integer,p_care_requested boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE d app_private.mx_invoice_draft_records%ROWTYPE; ids text[];
BEGIN
 IF auth.uid() IS NULL OR app_private.veil_current_rank()<>6 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner_required'; END IF;
 IF p_request_id IS NULL OR p_inquiry_id IS NULL OR p_addons IS NULL OR cardinality(p_addons)>19 OR array_position(p_addons,NULL) IS NOT NULL THEN RAISE EXCEPTION 'invalid_draft'; END IF;
 SELECT coalesce(array_agg(DISTINCT x ORDER BY x),ARRAY[]::text[]) INTO ids FROM unnest(p_addons) a(x);
 SELECT * INTO d FROM app_private.mx_invoice_draft_records WHERE request_id=p_request_id;
 IF NOT FOUND THEN
   INSERT INTO app_private.mx_invoice_draft_records(request_id,inquiry_id,package_key,addon_ids,website_count,care_requested,manifest,is_test,created_by)
   VALUES(p_request_id,p_inquiry_id,p_package,ids,p_website_count,p_care_requested,'{}'::jsonb,false,auth.uid())
   ON CONFLICT(request_id) DO NOTHING;
   SELECT * INTO STRICT d FROM app_private.mx_invoice_draft_records WHERE request_id=p_request_id;
 END IF;
 IF d.inquiry_id IS DISTINCT FROM p_inquiry_id OR d.package_key IS DISTINCT FROM p_package OR d.addon_ids IS DISTINCT FROM ids OR d.website_count IS DISTINCT FROM p_website_count OR d.care_requested IS DISTINCT FROM p_care_requested OR d.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'draft_request_conflict'; END IF;
 RETURN jsonb_build_object('id',d.id,'inquiry_id',d.inquiry_id,'is_test',d.is_test,'created_at',d.created_at,'manifest',d.manifest);
END;
$fn$;
REVOKE ALL ON FUNCTION public.mx_save_invoice_draft(uuid,uuid,text,text[],integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_save_invoice_draft(uuid,uuid,text,text[],integer,boolean) TO authenticated;
CREATE FUNCTION public.mx_list_invoice_drafts(p_inquiry_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $fn$
DECLARE result jsonb;
BEGIN
 IF auth.uid() IS NULL OR app_private.veil_current_rank()<>6 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner_required'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'inquiry_id',r.inquiry_id,'is_test',r.is_test,'created_at',r.created_at,'manifest',r.manifest) ORDER BY r.created_at DESC),'[]'::jsonb) INTO result
 FROM (SELECT * FROM app_private.mx_invoice_draft_records WHERE inquiry_id=p_inquiry_id ORDER BY created_at DESC LIMIT 20) r;
 RETURN result;
END;
$fn$;
REVOKE ALL ON FUNCTION public.mx_list_invoice_drafts(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_list_invoice_drafts(uuid) TO authenticated;
