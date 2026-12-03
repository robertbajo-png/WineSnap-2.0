-- Separate Windows-native release gate. Never replay as an ordinary migration.
BEGIN;
SET LOCAL search_path = '';
CREATE SCHEMA winesnap_native_erasure;
REVOKE ALL ON SCHEMA winesnap_native_erasure FROM PUBLIC, anon, authenticated, authenticator, service_role;

-- Identity only. This immutable slot is not an opt-in or a record of use.
CREATE TABLE winesnap_native_erasure.binding (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  owner uuid UNIQUE NOT NULL
);
CREATE TABLE winesnap_native_erasure.pending (
  owner uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  operation uuid NOT NULL UNIQUE,
  purged boolean NOT NULL DEFAULT false
);
ALTER TABLE winesnap_native_erasure.pending ENABLE ROW LEVEL SECURITY;
ALTER TABLE winesnap_native_erasure.binding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA winesnap_native_erasure FROM PUBLIC, anon, authenticated, authenticator, service_role;

-- These guards remain inert after a dormant restore without the native schema.
CREATE FUNCTION winesnap_local.native_journal_binding(_owner uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE bound boolean := false;
BEGIN
  IF to_regclass('winesnap_native_erasure.binding') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM winesnap_native_erasure.binding WHERE owner = $1)' INTO bound USING _owner;
  END IF;
  RETURN bound;
END $$;

CREATE FUNCTION public.windows_journal_account_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT winesnap_local.native_journal_binding(auth.uid()) AND public.privacy_account_active(auth.uid());
$$;
REVOKE ALL ON FUNCTION public.windows_journal_account_active() FROM PUBLIC, anon, authenticator, service_role;
GRANT EXECUTE ON FUNCTION public.windows_journal_account_active() TO authenticated;

CREATE FUNCTION winesnap_local.native_journal_require_hold()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE prepared boolean;
BEGIN
  IF winesnap_local.native_journal_binding(NEW.user_id) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM winesnap_native_erasure.pending WHERE owner = $1)' INTO prepared USING NEW.user_id;
    IF NOT prepared THEN RAISE EXCEPTION 'Native erasure has not been prepared'; END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION winesnap_local.native_journal_require_purge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE complete boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.deleted_at IS NULL OR NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
      RETURN NEW;
    END IF;
  END IF;
  IF winesnap_local.native_journal_binding(OLD.id) THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM winesnap_native_erasure.pending p
      JOIN public.privacy_erasure_receipts r ON r.user_id = p.owner WHERE p.owner = $1 AND p.purged)'
      INTO complete USING OLD.id;
    IF NOT complete THEN RAISE EXCEPTION 'Native erasure has not been completed'; END IF;
  END IF;
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  RETURN OLD;
END $$;

CREATE TRIGGER native_journal_hold_before_request
BEFORE INSERT ON public.privacy_erasure_receipts
FOR EACH ROW EXECUTE FUNCTION winesnap_local.native_journal_require_hold();
CREATE TRIGGER native_journal_purge_before_auth_erasure
BEFORE DELETE OR UPDATE OF deleted_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION winesnap_local.native_journal_require_purge();

CREATE FUNCTION winesnap_native_erasure.queue(_owner uuid, _operation uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT winesnap_local.native_journal_binding(_owner) OR _operation IS NULL THEN RETURN false; END IF;
  INSERT INTO winesnap_native_erasure.pending(owner,operation) VALUES (_owner,_operation)
    ON CONFLICT (owner) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM winesnap_native_erasure.pending WHERE owner = _owner AND operation = _operation) THEN
    RETURN false;
  END IF;
  PERFORM public.request_account_erasure(_owner);
  RETURN true;
END $$;

CREATE FUNCTION winesnap_native_erasure.purge_confirmed(_owner uuid, _operation uuid)
RETURNS boolean LANGUAGE sql SET search_path = '' AS $$
  WITH updated AS (
    UPDATE winesnap_native_erasure.pending p SET purged = true
    WHERE p.owner = _owner AND p.operation = _operation
      AND EXISTS (SELECT 1 FROM public.privacy_erasure_receipts r WHERE r.user_id = p.owner)
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM updated);
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA winesnap_native_erasure FROM PUBLIC, anon, authenticated, authenticator, service_role;
REVOKE ALL ON FUNCTION winesnap_local.native_journal_binding(uuid), winesnap_local.native_journal_require_hold(),
  winesnap_local.native_journal_require_purge() FROM PUBLIC, anon, authenticated, authenticator, service_role;
COMMIT;
