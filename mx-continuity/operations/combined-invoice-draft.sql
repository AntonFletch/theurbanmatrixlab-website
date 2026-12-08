-- Owner-only read-only draft manifest. Does not create payable invoices.
CREATE OR REPLACE FUNCTION public.mx_combined_invoice_draft(p_package text,p_addons text[] DEFAULT ARRAY[]::text[],p_website_count integer DEFAULT 1,p_care_requested boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path TO '' AS $fn$
DECLARE
  codes text[];
  result jsonb;
  setup_code text;
  care_code text;
  promo_line jsonb;
  promo_cents integer;
BEGIN
  IF auth.uid() IS NULL OR app_private.veil_current_rank() < 6 THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='owner_required';
  END IF;
  IF p_package IS NULL OR p_package NOT IN ('basic','business','continuity','custom')
    OR p_addons IS NULL OR cardinality(p_addons)>19 OR array_position(p_addons,NULL) IS NOT NULL
    OR p_website_count IS NULL OR p_website_count NOT BETWEEN 1 AND 100 OR p_care_requested IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='invalid_draft';
  END IF;
  SELECT coalesce(array_agg(DISTINCT 'mx-addon-'||x),ARRAY[]::text[]) INTO codes FROM unnest(p_addons) AS a(x);
  IF EXISTS(SELECT 1 FROM unnest(codes) AS a(x) WHERE NOT EXISTS(
      SELECT 1 FROM public.veil_service_catalog c WHERE c.code=a.x AND c.scope_limits->>'mx_continuity_addon'='true' AND c.scope_limits->>'checkout_allowed'='false')) THEN
    RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='unknown_addon';
  END IF;
  setup_code:=CASE p_package WHEN 'basic' THEN 'matrix-continuity-setup-89' WHEN 'business' THEN 'matrix-continuity-setup-199' WHEN 'continuity' THEN 'matrix-continuity-setup-400' END;
  care_code:=CASE p_package WHEN 'basic' THEN 'matrix-continuity-basic-25' WHEN 'business' THEN 'matrix-continuity-business-49' WHEN 'continuity' THEN 'matrix-continuity-care-89' END;
  IF setup_code IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.veil_service_catalog c WHERE c.code=setup_code AND c.active AND c.kind='one_time' AND c.setup_cents=(CASE p_package WHEN 'basic' THEN 8900 WHEN 'business' THEN 19900 ELSE 40000 END) AND c.scope_limits->>'stripe_price_mode'='test') THEN RAISE EXCEPTION 'catalog_mismatch'; END IF;
  IF p_care_requested AND care_code IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.veil_service_catalog c WHERE c.code=care_code AND c.active AND c.kind='recurring' AND c.recurring_cents=(CASE p_package WHEN 'basic' THEN 2500 WHEN 'business' THEN 4900 ELSE 8900 END) AND c.billing_interval='month' AND c.scope_limits->>'stripe_price_mode'='test') THEN RAISE EXCEPTION 'catalog_mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM public.veil_service_catalog c WHERE c.code=ANY(codes) AND (
    coalesce(c.scope_limits->>'pricing_kind','') NOT IN ('fixed','starting','recurring','custom')
    OR jsonb_typeof(c.scope_limits->'covered_services') IS DISTINCT FROM 'array'
    OR (c.scope_limits->>'pricing_kind' IN ('fixed','recurring') AND (c.scope_limits->>'stripe_price_mode' IS DISTINCT FROM 'test' OR coalesce(c.scope_limits->>'stripe_test_price_id','') !~ '^price_'))
    OR (c.scope_limits->>'pricing_kind'='recurring' AND (c.code<>'mx-addon-monthly-add-on-check-in' OR c.recurring_cents<>1500 OR c.kind<>'recurring' OR c.billing_interval IS DISTINCT FROM 'month'))
    OR (c.scope_limits->>'pricing_kind'<>'recurring' AND c.kind<>'one_time')
  )) THEN RAISE EXCEPTION 'catalog_mismatch'; END IF;
  WITH addons AS (
    SELECT c.*,c.scope_limits->>'pricing_kind' AS pricing FROM public.veil_service_catalog c WHERE c.code=ANY(codes)
  ), duplicate_services AS (
    SELECT s.service FROM addons a CROSS JOIN LATERAL jsonb_array_elements_text(a.scope_limits->'covered_services') s(service)
    GROUP BY s.service HAVING count(*)>1
  ), invoice_lines AS (
    SELECT c.code,c.name,'fixed'::text AS pricing,1 AS quantity,c.setup_cents AS unit_cents,false AS monthly,c.sort_order FROM public.veil_service_catalog c WHERE c.code=setup_code
    UNION ALL
    SELECT c.code,c.name,'recurring',1,c.recurring_cents,true,c.sort_order FROM public.veil_service_catalog c WHERE p_care_requested AND c.code=care_code
    UNION ALL
    SELECT a.code,a.name,a.pricing,CASE WHEN a.pricing='recurring' THEN p_website_count ELSE 1 END,
      CASE WHEN a.pricing='custom' THEN NULL WHEN a.pricing='recurring' THEN a.recurring_cents ELSE a.setup_cents END,
      a.pricing='recurring',a.sort_order FROM addons a
  ), flags AS (
    SELECT EXISTS(SELECT 1 FROM duplicate_services) AS duplicate_scope,
      EXISTS(SELECT 1 FROM addons WHERE pricing='custom') AS custom_scope,
      EXISTS(SELECT 1 FROM addons WHERE pricing='starting') AS starting_scope,
      EXISTS(SELECT 1 FROM addons WHERE pricing='recurring') AS checkin
  )
  SELECT jsonb_build_object('status','draft_only','currency','usd','payment_authorized',false,'third_party_fees_excluded',true,
    'setup_lines',coalesce((SELECT jsonb_agg(jsonb_build_object('code',code,'name',name,'quantity',quantity,'unit_cents',unit_cents,'line_total_cents',quantity*unit_cents,'pricing_kind',pricing) ORDER BY sort_order,code) FROM invoice_lines WHERE NOT monthly),'[]'::jsonb),
    'monthly_lines',coalesce((SELECT jsonb_agg(jsonb_build_object('code',code,'name',name,'quantity',quantity,'unit_cents',unit_cents,'line_total_cents',quantity*unit_cents,'pricing_kind',pricing) ORDER BY sort_order,code) FROM invoice_lines WHERE monthly),'[]'::jsonb),
    'setup_estimate_cents',CASE WHEN p_package='custom' OR f.duplicate_scope OR f.custom_scope THEN NULL ELSE coalesce((SELECT sum(quantity*unit_cents) FROM invoice_lines WHERE NOT monthly),0) END,
    'monthly_estimate_cents',CASE WHEN p_package='custom' AND p_care_requested THEN NULL ELSE coalesce((SELECT sum(quantity*unit_cents) FROM invoice_lines WHERE monthly),0) END,
    'setup_is_starting',f.starting_scope,
    'blockers',to_jsonb(array_remove(ARRAY['written_scope_approval_required','payment_disabled',CASE WHEN p_package='custom' THEN 'custom_package_quote' END,CASE WHEN f.duplicate_scope THEN 'overlapping_deliverables' END,CASE WHEN f.custom_scope OR f.starting_scope THEN 'scope_and_price_confirmation' END,CASE WHEN p_care_requested THEN 'care_consent_required' END,CASE WHEN f.checkin THEN 'check_in_consent_required' END],NULL)))
  INTO result FROM flags f;
  IF result->>'setup_estimate_cents' IS NULL OR result->>'setup_is_starting'='true' THEN
    RETURN result||jsonb_build_object('promotion_addon_id',NULL,'promotion_discount_cents',NULL,'setup_after_promotion_cents',NULL,'promotion_pending',true);
  END IF;
  SELECT l INTO promo_line FROM jsonb_array_elements(result->'setup_lines') l
  WHERE l->>'code' LIKE 'mx-addon-%' AND l->>'pricing_kind'='fixed'
  ORDER BY (l->>'line_total_cents')::integer DESC,(l->>'code') COLLATE "C" ASC LIMIT 1;
  promo_cents:=coalesce((promo_line->>'line_total_cents')::integer/10,0);
  RETURN result||jsonb_build_object('promotion_addon_id',substr(promo_line->>'code',10),'promotion_discount_cents',promo_cents,'setup_after_promotion_cents',(result->>'setup_estimate_cents')::integer-promo_cents,'promotion_pending',false);
END;
$fn$;
REVOKE ALL ON FUNCTION public.mx_combined_invoice_draft(text,text[],integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mx_combined_invoice_draft(text,text[],integer,boolean) TO authenticated;
