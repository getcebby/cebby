BEGIN;
SELECT plan(17);

-- 1-4. The key.
SELECT is((SELECT count(*) FROM public.app_secrets WHERE name = 'internal_fn_key'), 1::bigint, 'the key exists');
SELECT ok((SELECT value ~ '^[0-9a-f]{64}$' FROM public.app_secrets WHERE name = 'internal_fn_key'),
    'it is 64 random hex characters');
SELECT ok(NOT has_table_privilege(r, 'public.app_secrets', 'SELECT'), r || ' cannot read app_secrets')
FROM unnest(ARRAY['anon', 'authenticated']) AS r;

UPDATE public.app_secrets SET value = repeat('a', 64) WHERE name = 'internal_fn_key';
DELETE FROM public.app_secrets WHERE name = 'internal_fn_jwt';
SELECT is(private.internal_fn_headers(), NULL, 'no headers without the gateway bearer');
INSERT INTO public.app_secrets (name, value) VALUES ('internal_fn_jwt', 'test.jwt.value');
SELECT is(private.internal_fn_headers(),
    jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer test.jwt.value',
                       'x-cebby-internal-key', repeat('a', 64)),
    'bearer, key and content type');
SELECT is(private.internal_fn_headers() -> 'x-cebby-internal-key', to_jsonb(repeat('a', 64)),
    'the key header carries the current key');

-- 15-17. The fan-out sends them, with the same body as before.
INSERT INTO public.accounts (account_id, name, type, kind, is_active, discovery_path)
VALUES ('t-key-luma', 'Key test', 'luma', 'luma_calendar', true, 'keytest');
DELETE FROM net.http_request_queue;
SELECT ok(private.fan_out_account_syncs('luma', 'http://127.0.0.1:1/fanout') >= 1, 'the fan-out queues requests');
SELECT ok((SELECT bool_and(headers -> 'x-cebby-internal-key' = to_jsonb(repeat('a', 64)))
           FROM net.http_request_queue WHERE url = 'http://127.0.0.1:1/fanout'),
    'every fan-out request carries the key');
SELECT ok((SELECT bool_or(convert_from(body, 'UTF8')::jsonb ->> 'discovery_path' = 'keytest')
           FROM net.http_request_queue WHERE url = 'http://127.0.0.1:1/fanout'),
    'and still posts the whole accounts row, for the functions deployed before this change');

-- 18-19. The search trigger sends them.
DELETE FROM net.http_request_queue;
INSERT INTO public.events (id, name, start_time) VALUES (9000000000777, 'key test event', now());
SELECT is((SELECT count(*) FROM net.http_request_queue WHERE url LIKE '%/functions/v1/sync-event'), 1::bigint,
    'an event change queues one search sync');
SELECT is((SELECT headers -> 'x-cebby-internal-key' FROM net.http_request_queue WHERE url LIKE '%/functions/v1/sync-event'),
    to_jsonb(repeat('a', 64)), 'with the key');

-- 20-22. The link checks build theirs the same way (inspected, not called).
SELECT ok(pg_get_functiondef('private.run_link_checks()'::regprocedure) LIKE '%private.internal_fn_headers()%',
    'the link checks use the shared headers');
SELECT ok(pg_get_functiondef('private.run_link_checks()'::regprocedure) NOT LIKE '%''Authorization''%',
    'and build no headers of their own');
SELECT ok(pg_get_functiondef('private.run_link_checks()'::regprocedure) LIKE '%private.record_link_check_runs()%',
    'and still record their start');

SELECT ok(NOT has_function_privilege(r, 'private.internal_fn_headers()', 'EXECUTE'), r || ' cannot execute helper') FROM unnest(ARRAY['anon', 'authenticated']) r;
SELECT * FROM finish();
ROLLBACK;
