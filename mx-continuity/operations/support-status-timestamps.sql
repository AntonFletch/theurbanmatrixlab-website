CREATE FUNCTION app_private.mx_stamp_support_status() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO '' AS $fn$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.updated_at := clock_timestamp();
    IF NEW.status IN ('resolved','closed') THEN
      NEW.resolved_at := COALESCE(OLD.resolved_at, NEW.updated_at);
    ELSIF OLD.status IN ('resolved','closed') THEN
      NEW.resolved_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION app_private.mx_stamp_support_status() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER mx_support_ticket_stamp_update BEFORE UPDATE OF status ON public.veil_support_tickets FOR EACH ROW WHEN (OLD.category='support' AND NEW.category='support' AND OLD.source IN ('public_web','client_portal') AND NEW.source IN ('public_web','client_portal')) EXECUTE FUNCTION app_private.mx_stamp_support_status();
