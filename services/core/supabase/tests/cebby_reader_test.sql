-- What the production read-only login can and cannot do. Its limits are the
-- privileges it lacks, so the write checks run with read-only mode switched off.
BEGIN;
SELECT plan(37);

-- A row in each kind of table, so "can read" means seeing it, not an empty result.
INSERT INTO public.accounts (account_id, name, type, kind) VALUES ('t-reader', 'Reader test', 'facebook', 'test');
INSERT INTO public.events (id, name, start_time, status) VALUES (9000000000001, 'reader test draft', now(), 'draft');
INSERT INTO public.service_health_events (bucket, source, status, severity, fingerprint, message)
VALUES ('luma', 'reader-test', 'success', 'info', 'reader-test', 'reader test');

-- 1-7. The role itself.
SELECT ok(rolcanlogin, 'it can log in') FROM pg_roles WHERE rolname = 'cebby_reader';
SELECT ok(NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication), 'it has no admin attributes')
FROM pg_roles WHERE rolname = 'cebby_reader';
SELECT is((SELECT count(*) FROM pg_auth_members WHERE member = 'cebby_reader'::regrole), 0::bigint,
    'it belongs to no other role');
SELECT ok((SELECT rolconfig FROM pg_roles WHERE rolname = 'cebby_reader')
    @> ARRAY['default_transaction_read_only=on', 'statement_timeout=30s'], 'its sessions start read-only with a 30s limit');
SELECT is((SELECT count(*) FROM pg_class WHERE relowner = 'cebby_reader'::regrole), 0::bigint, 'it owns nothing');
SELECT ok(NOT has_schema_privilege('cebby_reader', s, 'USAGE'), 'it cannot enter the schema ' || s)
FROM unnest(ARRAY['private', 'cron']) AS s;

-- 8-9. The whole list of what it can read in public, and that it can only read.
-- A new table belongs here only if a migration granted it on purpose.
SELECT is(
    (SELECT array_agg(relname::text ORDER BY relname::text COLLATE "C") FROM pg_class
      WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_any_column_privilege('cebby_reader', oid, 'SELECT')),
    ARRAY['accounts', 'communities', 'cron_job_runs', 'cron_jobs', 'event_audit_logs', 'event_organizers',
          'event_reliability_metrics', 'event_slugs', 'event_source_links', 'event_tags', 'events',
          'organizations', 'recent_ingest_calls', 'recent_typesense_calls',
          'service_health_bucket_summary', 'service_health_events', 'tags', 'venues'],
    'it can read exactly these tables and views'
);
SELECT is_empty(
    $$SELECT oid::regclass FROM pg_class
      WHERE relnamespace IN ('public'::regnamespace, 'private'::regnamespace, 'supabase_migrations'::regnamespace)
        AND relkind IN ('r', 'p', 'v', 'm', 'f')
        AND (has_table_privilege('cebby_reader', oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
             OR has_any_column_privilege('cebby_reader', oid, 'INSERT, UPDATE, REFERENCES'))$$,
    'it can write to none of them'
);

-- 10-11. SECURITY DEFINER functions run with their owner's rights, so each one it
-- can reach is a possible way around everything above.
SELECT is_empty(
    $$SELECT p.oid::regprocedure FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
        AND p.prorettype NOT IN ('trigger'::regtype, 'event_trigger'::regtype)
        AND has_function_privilege('cebby_reader', p.oid, 'EXECUTE')
        AND p.proname NOT IN ('get_scraper_status', 'get_scraper_history')$$,
    'the only owner-rights functions it can call are the two public status readers'
);
SELECT hasnt_function('public', 'fan_out_account_syncs', 'the fan-out is no longer callable by the public');

-- 12-15. The crons still call the fan-out, at its new address, and nobody through the API sees the jobs.
SELECT is((SELECT count(*) FROM cron.job WHERE command LIKE '%private.fan_out_account_syncs(%'), 4::bigint,
    'all four finding crons call the moved fan-out');
SELECT is((SELECT count(*) FROM cron.job WHERE command LIKE '%public.fan_out_account_syncs(%'), 0::bigint,
    'no cron calls the old address');
SELECT ok(NOT has_table_privilege(r, 'public.cron_jobs', 'SELECT') AND NOT has_table_privilege(r, 'public.cron_job_runs', 'SELECT'),
    r || ' cannot read the cron views')
FROM unnest(ARRAY['anon', 'authenticated']) AS r;

-- For the test only: let it become the role, and let the role call pgTAP.
GRANT cebby_reader TO postgres WITH SET TRUE;
GRANT USAGE ON SCHEMA extensions TO cebby_reader;
SET LOCAL ROLE cebby_reader;

-- 16-22. Reads, including rows that row level security hides from visitors.
SELECT is((SELECT count(*) FROM public.events WHERE id = 9000000000001), 1::bigint, 'it sees a draft event');
SELECT is((SELECT count(*) FROM public.accounts WHERE account_id = 't-reader'), 1::bigint, 'it sees accounts');
SELECT is((SELECT count(*) FROM public.service_health_events WHERE source = 'reader-test'), 1::bigint, 'it sees health events');
SELECT lives_ok('SELECT * FROM public.service_health_bucket_summary', 'it reads the health summary');
SELECT ok((SELECT count(*) FROM public.cron_jobs) >= 5, 'it sees the cron jobs');
SELECT lives_ok('SELECT * FROM public.cron_job_runs', 'it reads the cron history');
SELECT ok((SELECT count(*) FROM supabase_migrations.schema_migrations) > 0, 'it sees which migrations are applied');

-- 23-26. Secrets and personal data.
SELECT throws_ok('SELECT * FROM public.' || t, '42501', NULL, 'it cannot read ' || t)
FROM unnest(ARRAY['app_secrets', 'account_secrets', 'profiles', 'event_registrations']) AS t;

-- 27-37. Writes, with the read-only seatbelt off.
SET LOCAL transaction_read_only = off;
SELECT throws_ok(q, '42501', NULL, 'refused: ' || q) FROM unnest(ARRAY[
    $$INSERT INTO public.events (name, start_time) VALUES ('x', now())$$,
    $$UPDATE public.events SET name = 'x'$$,
    $$DELETE FROM public.events$$,
    $$TRUNCATE public.events$$,
    $$DELETE FROM public.accounts$$,
    $$DELETE FROM public.cron_jobs$$,
    $$DELETE FROM supabase_migrations.schema_migrations$$,
    $$CREATE TABLE public.reader_made_this (id int)$$,
    $$SELECT private.fan_out_account_syncs('luma', 'http://127.0.0.1:1')$$,
    $$SELECT cron.schedule('reader-job', '0 0 1 1 *', 'SELECT 1')$$,
    $$SELECT net.http_get('http://127.0.0.1:1')$$
]) AS q;

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
