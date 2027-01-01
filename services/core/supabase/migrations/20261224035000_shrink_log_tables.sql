-- ============================================================================
-- Shrink the two log tables and keep them small
-- ============================================================================
--
-- On 2026-12-28 the database was 413 MB of Supabase's 500 MB Free limit, and
-- two log tables were 375 MB of it:
--
--   - net._http_response, pg_net's response log: 123 MB for 194 rows. The
--     hourly prune (20260501010000) deletes rows, but nothing vacuums the
--     table, so the deleted rows' space is never reused. Autovacuum works from
--     activity counters, and this table's have stopped moving.
--   - public.service_health_events: 252 MB, every row since May. Nothing ever
--     deleted old ones.
--
-- What reads them: /status looks back 7 days, the watchdog and the admin
-- /health page 24 hours, recent_ingest_calls and recent_typesense_calls at
-- most 24 hours. 90 days of health history leaves room to look into something
-- older.
--
-- The deleted health history can't be restored: backups leave this table out
-- (scripts/db-backup/README.md).
--
-- Numbered before 20261224040000, which waits in an open pull request: the
-- deploy refuses a migration older than the newest one already applied.
-- ============================================================================

-- 1. Drop the health rows older than 90 days. DELETE wouldn't give the space
--    back, and VACUUM FULL can't run in a migration, so set aside the rows to
--    keep, empty the table and put them back. One DO block, so it all happens
--    or none of it does. Writers wait on the lock meanwhile.
DO $$
DECLARE
    v_kept     bigint;
    v_restored bigint;
BEGIN
    LOCK TABLE public.service_health_events IN ACCESS EXCLUSIVE MODE;

    CREATE TEMP TABLE kept_health_events ON COMMIT DROP AS
    SELECT * FROM public.service_health_events
     WHERE occurred_at >= now() - INTERVAL '90 days';
    GET DIAGNOSTICS v_kept = ROW_COUNT;

    -- Keeps the id sequence where it is.
    TRUNCATE public.service_health_events;

    INSERT INTO public.service_health_events
    SELECT * FROM kept_health_events ORDER BY id;
    GET DIAGNOSTICS v_restored = ROW_COUNT;

    IF v_restored <> v_kept THEN
        RAISE EXCEPTION 'kept % health rows but put back %', v_kept, v_restored;
    END IF;
    RAISE NOTICE 'service_health_events: kept % rows', v_kept;
END
$$;

-- 2. Empty the response log. It only ever holds the last 24 hours, for debugging.
TRUNCATE net._http_response;

-- 3. Keep both small. Times are UTC, clear of the finding runs (every 6 hours
--    from midnight, :00 to :45) and the hourly link checks (:40).
SELECT cron.schedule(
    'prune-service-health-events',
    '23 21 * * *',
    $cron$
    DELETE FROM public.service_health_events
     WHERE occurred_at < now() - INTERVAL '90 days';
    $cron$
);

-- One statement only: pg_cron runs several as a transaction, and VACUUM refuses
-- to run in one.
SELECT cron.schedule(
    'vacuum-pg-net-response-log',
    '33 21 * * *',
    'VACUUM net._http_response'
);

-- The same job, made by hand in production and switched off since.
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pg-vacuum';
