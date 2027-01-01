INSERT INTO public.app_secrets (name, value, description)
VALUES (
    'internal_fn_key',
    replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
    'Sent as x-cebby-internal-key by internal callers of the import Edge Functions. Rotate with UPDATE.'
)
ON CONFLICT (name) DO NOTHING;

CREATE OR REPLACE FUNCTION private.internal_fn_headers()
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT jsonb_strip_nulls(jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || jwt.value,
        'x-cebby-internal-key', key.value
    ))
    FROM public.app_secrets jwt
    JOIN public.app_secrets key ON key.name = 'internal_fn_key' AND key.value <> ''
    WHERE jwt.name = 'internal_fn_jwt'
$$;

REVOKE EXECUTE ON FUNCTION private.internal_fn_headers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.internal_fn_headers() TO service_role;

COMMENT ON FUNCTION private.internal_fn_headers() IS
    'Content-Type, the gateway bearer (app_secrets.internal_fn_jwt) and x-cebby-internal-key (app_secrets.internal_fn_key) for pg_net calls to Edge Functions. NULL when either key is missing.';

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
        RAISE EXCEPTION 'Internal function credentials are missing';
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
        RAISE EXCEPTION 'Internal function credentials are missing';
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
        RAISE WARNING 'Internal function credentials missing — skipping Typesense sync for event %', v_event_id;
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
