-- recent_ingest_calls and recent_typesense_calls show pg_net's response log:
-- scraper results, error text and account ids. Only the service role (the admin
-- dashboard) and cebby_reader may read them, never the public API keys.
BEGIN;
SELECT plan(12);

SELECT ok(NOT has_table_privilege(r, v, 'SELECT'), r || ' cannot read ' || v)
FROM unnest(ARRAY['anon', 'authenticated']) AS r,
     unnest(ARRAY['public.recent_ingest_calls', 'public.recent_typesense_calls']) AS v;

SELECT ok(has_table_privilege(r, v, 'SELECT'), r || ' still reads ' || v)
FROM unnest(ARRAY['service_role', 'cebby_reader']) AS r,
     unnest(ARRAY['public.recent_ingest_calls', 'public.recent_typesense_calls']) AS v;

-- What the REST API would do with the public key: a permission error, not rows.
SET LOCAL ROLE anon;
SELECT throws_ok('SELECT 1 FROM public.recent_ingest_calls', '42501', NULL,
    'anon reading recent_ingest_calls gets a permission error');
SELECT throws_ok('SELECT 1 FROM public.recent_typesense_calls', '42501', NULL,
    'anon reading recent_typesense_calls gets a permission error');
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT throws_ok('SELECT 1 FROM public.recent_ingest_calls', '42501', NULL,
    'authenticated reading recent_ingest_calls gets a permission error');
SELECT throws_ok('SELECT 1 FROM public.recent_typesense_calls', '42501', NULL,
    'authenticated reading recent_typesense_calls gets a permission error');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
