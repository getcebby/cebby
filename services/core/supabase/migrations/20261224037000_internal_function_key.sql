-- ============================================================================
-- A key only internal callers hold, for the import Edge Functions
-- ============================================================================
--
-- The functions gateway accepts any valid project JWT, and pg_cron's bearer
-- (app_secrets.internal_fn_jwt) is the legacy anon JWT. So the import functions
-- (*-scraper, retrieve-and-sync-*, cron-sync-*) and sync-event now also want
-- app_secrets.internal_fn_key in the x-cebby-internal-key header, checked in
-- services/core/supabase/shared/internal-call.ts. Who sends it:
--   - pg_cron and the search trigger, through private.internal_fn_headers()
--     below;
--   - the admin app and the scripts, which read it with the service role;
--   - the cron-sync-* functions, for the calls they make to other functions.
--
-- The key is made here, from gen_random_uuid() (pg_strong_random). Nobody has
-- to set it by hand. app_secrets is readable by service_role and postgres only,
-- but every request the database sends waits a few seconds in
-- net.http_request_queue with its headers. The net schema isn't exposed to the
-- API roles; database logins that can read pg_net's tables can see it there.
--
-- Rollout: until this migration runs, the functions find no key and let calls
-- through as before, so the order the functions and this migration deploy in
-- doesn't matter. From here on every call must carry the key, and the key can't
-- be deleted or blanked (section 2), so the functions can't fall back to the
-- open state. To change it, UPDATE the value; functions pick it up within a
-- minute.
--
-- The bodies pg_cron posts are unchanged, still the whole accounts row, so the
-- functions deployed before this change keep working. The new functions read
-- only account_id from it and load the row from the database.
--
-- Numbered after 20261224036000 and before 20261224040000, which waits in an
-- open pull request: the deploy refuses a migration older than the newest one
-- already applied.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. The key
-- ----------------------------------------------------------------------------

INSERT INTO public.app_secrets (name, value, description)
VALUES (
    'internal_fn_key',
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    'Sent as x-cebby-internal-key by internal callers of the import Edge Functions. Rotate with UPDATE; never delete.'
)
ON CONFLICT (name) DO NOTHING;


-- ----------------------------------------------------------------------------
-- 2. It can be changed, not removed
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.keep_internal_fn_key()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'TRUNCATE' THEN
        IF EXISTS (SELECT 1 FROM public.app_secrets WHERE name = 'internal_fn_key') THEN
            RAISE EXCEPTION 'app_secrets holds internal_fn_key, which must not be removed';
        END IF;
        RETURN NULL;
    END IF;
    IF OLD.name = 'internal_fn_key' THEN
        IF TG_OP = 'DELETE' OR NEW.name IS DISTINCT FROM OLD.name THEN
            RAISE EXCEPTION 'internal_fn_key must not be removed; UPDATE its value to rotate it';
        END IF;
        IF length(coalesce(NEW.value, '')) < 32 THEN
            RAISE EXCEPTION 'internal_fn_key must be at least 32 characters';
        END IF;
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS keep_internal_fn_key ON public.app_secrets;
CREATE TRIGGER keep_internal_fn_key
    BEFORE UPDATE OR DELETE ON public.app_secrets
    FOR EACH ROW EXECUTE FUNCTION private.keep_internal_fn_key();

DROP TRIGGER IF EXISTS keep_internal_fn_key_truncate ON public.app_secrets;
CREATE TRIGGER keep_internal_fn_key_truncate
    BEFORE TRUNCATE ON public.app_secrets
    FOR EACH STATEMENT EXECUTE FUNCTION private.keep_internal_fn_key();


-- ----------------------------------------------------------------------------
-- 3. Headers for every call the database makes to an Edge Function
-- ----------------------------------------------------------------------------
--
-- NULL when internal_fn_jwt isn't set, as the callers already handle. The key
-- header is left out while there is no key.

CREATE OR REPLACE FUNCTION private.internal_fn_headers()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT jsonb_strip_nulls(jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || jwt.value,
        'x-cebby-internal-key', (SELECT value FROM public.app_secrets WHERE name = 'internal_fn_key')
    ))
    FROM public.app_secrets jwt
    WHERE jwt.name = 'internal_fn_jwt'
$$;

COMMENT ON FUNCTION private.internal_fn_headers() IS
    'Content-Type, the gateway bearer (app_secrets.internal_fn_jwt) and x-cebby-internal-key (app_secrets.internal_fn_key) for pg_net calls to Edge Functions. NULL when internal_fn_jwt is not set.';


-- ----------------------------------------------------------------------------
-- 4. The three senders use it. Otherwise as before:
--    fan_out_account_syncs from 20260430000000 (moved to private in
--    20261224030000), run_link_checks from 20261104020000,
--    notify_typesense_event_change from 20260430030000.
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.fan_out_account_syncs(
    p_type text,
    p_fn_url text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, net
AS $$
DECLARE
    n bigint := 0;
    rec record;
    fn_headers jsonb;
BEGIN
    fn_headers := private.internal_fn_headers();
    IF fn_headers IS NULL THEN
        RAISE EXCEPTION 'app_secrets.internal_fn_jwt is not set — run: INSERT INTO public.app_secrets(name,value) VALUES(''internal_fn_jwt'',''<JWT>'')';
    END IF;

    FOR rec IN
        SELECT * FROM public.accounts
        WHERE type = p_type AND is_active = true
    LOOP
        PERFORM net.http_post(
            url := p_fn_url,
            headers := fn_headers,
            body := to_jsonb(rec),
            timeout_milliseconds := 60000
        );
        n := n + 1;
    END LOOP;

    RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION private.run_link_checks()
RETURNS bigint
LANGUAGE plpgsql
SET search_path = public, net
AS $$
DECLARE
    n bigint := 0;
    rec record;
    fn_headers jsonb;
BEGIN
    fn_headers := private.internal_fn_headers();
    IF fn_headers IS NULL THEN
        RAISE EXCEPTION 'app_secrets.internal_fn_jwt is not set — run: INSERT INTO public.app_secrets(name,value) VALUES(''internal_fn_jwt'',''<JWT>'')';
    END IF;

    PERFORM private.record_link_check_runs();

    FOR rec IN SELECT * FROM private.link_check_requests() LOOP
        PERFORM net.http_post(
            url := 'https://enwcrupzidbcwimyttla.supabase.co/functions/v1/' || rec.fn_name,
            headers := fn_headers,
            body := rec.body,
            timeout_milliseconds := 60000
        );
        n := n + 1;
    END LOOP;

    RETURN n;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_typesense_event_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, net
AS $$
DECLARE
    v_event_id   bigint;
    v_headers    jsonb;
    v_url        text := 'https://enwcrupzidbcwimyttla.supabase.co/functions/v1/sync-event';
BEGIN
    -- COALESCE handles INSERT/UPDATE (use NEW) and DELETE (use OLD).
    v_event_id := COALESCE(NEW.id, OLD.id);

    v_headers := private.internal_fn_headers();
    IF v_headers IS NULL THEN
        -- Don't block the write; just log and skip the sync. The nightly batch
        -- will catch up.
        RAISE WARNING 'app_secrets.internal_fn_jwt not set — skipping Typesense sync for event %', v_event_id;
        RETURN COALESCE(NEW, OLD);
    END IF;

    -- pg_net.http_post is async — returns immediately, queues the request,
    -- delivers in the background. Trigger does not wait on the HTTP roundtrip.
    PERFORM net.http_post(
        url := v_url,
        headers := v_headers,
        body := jsonb_build_object('event_id', v_event_id),
        timeout_milliseconds := 10000
    );

    RETURN COALESCE(NEW, OLD);
END;
$$;
