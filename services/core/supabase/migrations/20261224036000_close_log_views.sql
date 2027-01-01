-- ============================================================================
-- Close the two pg_net log views to the API roles
-- ============================================================================
--
-- public.recent_ingest_calls (20260430000000) and public.recent_typesense_calls
-- (20260430040000) show the start of every response pg_net received: scraper
-- results, error messages and account ids. They are for the service role. A new
-- view in public picks up grants for the API roles by default (see
-- 20261224030000_cebby_reader.sql), so state the intended access explicitly, as
-- 20261103030000 does for service_health_bucket_summary.
--
-- Who still reads them:
--   - the admin dashboard (apps/admin/src/pages/index.astro), as service_role;
--   - cebby_reader, through its own grant in 20261224030000.
-- Nothing reads them with the anon or authenticated key.
--
-- Revoking a view's SELECT is safe on Supabase's Postgres. Only a revoked
-- EXECUTE on a public function crashes the server (ARCHITECTURE.md).
--
-- Numbered before 20261224040000, which waits in an open pull request: the
-- deploy refuses a migration older than the newest one already applied.
-- ============================================================================

REVOKE ALL ON public.recent_ingest_calls, public.recent_typesense_calls FROM PUBLIC, anon, authenticated;

-- Unchanged, restated so the intended readers are in one place.
GRANT SELECT ON public.recent_ingest_calls, public.recent_typesense_calls TO service_role;
