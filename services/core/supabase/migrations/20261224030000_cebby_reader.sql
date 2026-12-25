-- ============================================================================
-- cebby_reader: a login that can read production and not change it
-- ============================================================================
--
-- For agents and ad-hoc checks from a laptop, instead of the database password.
-- Design: docs/superpowers/specs/2026-11-06-laptop-prod-access-design.md §2, on
-- the branch docs/laptop-prod-access.
--
-- The role has no password here, so nobody can log in as it until Dorell sets
-- one by hand. The password must never appear in this public repo.
--
-- What makes it read-only is what it is NOT granted. The settings below are
-- seatbelts against accidents: any session can switch them off.
--
-- One gap can't be closed here: Supabase's pg_net lets every login write to its
-- own net.http_request_queue and net._http_response, and only Supabase can
-- revoke that. The read-only default covers it against accidents.
--
-- A new table is unreadable until a migration grants it, so a future secrets
-- table isn't exposed by accident. After granting one, add it to the list in
-- tests/cebby_reader_test.sql.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. fan_out_account_syncs moves to the private schema
-- ----------------------------------------------------------------------------
--
-- It is SECURITY DEFINER and executable by everyone, so any login, and the
-- public anon key, could start a scrape of every account. The private schema is
-- closed to them. Moving it is the safe way: a revoked public function crashes
-- Supabase's Postgres when an API role calls it.

ALTER FUNCTION public.fan_out_account_syncs(text, text) SET SCHEMA private;

-- Point the finding crons at the new place. cron.schedule with an existing job
-- name replaces that job's command and leaves the rest of the job alone.
SELECT cron.schedule(
    jobname,
    schedule,
    replace(command, 'public.fan_out_account_syncs(', 'private.fan_out_account_syncs(')
)
FROM cron.job
WHERE command LIKE '%public.fan_out_account_syncs(%';


-- ----------------------------------------------------------------------------
-- 2. The role
-- ----------------------------------------------------------------------------
--
-- BYPASSRLS lets it see every row of the tables granted below. Without it, a
-- table with row level security and no policy for this role reads as empty,
-- which looks like missing data. It gives no access to a table by itself.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cebby_reader') THEN
        CREATE ROLE cebby_reader;
    END IF;
END
$$;

ALTER ROLE cebby_reader WITH LOGIN NOINHERIT NOCREATEDB NOCREATEROLE BYPASSRLS;
ALTER ROLE cebby_reader SET default_transaction_read_only = on;
ALTER ROLE cebby_reader SET statement_timeout = '30s';


-- ----------------------------------------------------------------------------
-- 3. Cron jobs, through views
-- ----------------------------------------------------------------------------
--
-- Not through USAGE on the cron schema: cron.schedule() is executable by
-- everyone who can reach the schema, so that would let the reader add jobs.

CREATE VIEW public.cron_jobs AS
SELECT jobid, jobname, schedule, active, command
FROM cron.job;

CREATE VIEW public.cron_job_runs AS
SELECT r.runid, r.jobid, j.jobname, r.status, r.return_message, r.start_time, r.end_time
FROM cron.job_run_details r
LEFT JOIN cron.job j USING (jobid);

COMMENT ON VIEW public.cron_jobs IS 'pg_cron jobs, for cebby_reader. Not for the API.';
COMMENT ON VIEW public.cron_job_runs IS 'pg_cron run history, for cebby_reader. Not for the API.';

-- New objects in public are granted to the API roles automatically.
REVOKE ALL ON public.cron_jobs, public.cron_job_runs FROM PUBLIC, anon, authenticated, service_role;


-- ----------------------------------------------------------------------------
-- 4. What it can read
-- ----------------------------------------------------------------------------
--
-- Left out on purpose: app_secrets and account_secrets (secrets), profiles and
-- event_registrations (people's personal data), and the private schema.

GRANT USAGE ON SCHEMA public, supabase_migrations TO cebby_reader;

GRANT SELECT ON
    public.accounts,
    public.event_audit_logs,
    public.event_organizers,
    public.event_slugs,
    public.event_source_links,
    public.event_tags,
    public.events,
    public.organizations,
    public.service_health_events,
    public.tags,
    public.venues,
    public.cron_job_runs,
    public.cron_jobs,
    public.event_reliability_metrics,
    public.recent_ingest_calls,
    public.recent_typesense_calls,
    public.service_health_bucket_summary,
    supabase_migrations.schema_migrations
    TO cebby_reader;
