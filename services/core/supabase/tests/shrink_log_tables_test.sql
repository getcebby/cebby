-- The daily jobs that keep the two log tables small. The one-time shrink in the
-- same migration runs before any test data exists, so it isn't covered here.
BEGIN;
SELECT plan(6);

DELETE FROM public.service_health_events;
INSERT INTO public.service_health_events (bucket, source, status, fingerprint, occurred_at) VALUES
    ('luma', 'shrink-test', 'success', 'today',   now()),
    ('luma', 'shrink-test', 'success', 'day-89',  now() - INTERVAL '89 days'),
    ('luma', 'shrink-test', 'error',   'day-91',  now() - INTERVAL '91 days'),
    ('luma', 'shrink-test', 'success', 'day-200', now() - INTERVAL '200 days');

SELECT is((SELECT count(*) FROM cron.job WHERE jobname = 'prune-service-health-events' AND active), 1::bigint,
    'the health history prune is scheduled');

-- Run the job's own command.
DO $$
BEGIN
    EXECUTE (SELECT command FROM cron.job WHERE jobname = 'prune-service-health-events');
END
$$;
SELECT results_eq(
    $$ SELECT fingerprint FROM public.service_health_events ORDER BY occurred_at DESC $$,
    $$ VALUES ('today'), ('day-89') $$,
    'it deletes rows older than 90 days and keeps the rest'
);

SELECT is((SELECT command FROM cron.job WHERE jobname = 'vacuum-pg-net-response-log' AND active),
    'VACUUM net._http_response', 'the response log vacuum is scheduled as a single statement');
SELECT ok(has_table_privilege((SELECT username FROM cron.job WHERE jobname = 'vacuum-pg-net-response-log'),
    'net._http_response', 'MAINTAIN'), 'and its login may vacuum that table');
SELECT is((SELECT count(*) FROM cron.job WHERE jobname = 'prune-pg-net-response-log' AND active), 1::bigint,
    'the hourly response log prune is still there');
SELECT is((SELECT count(*) FROM cron.job WHERE jobname = 'pg-vacuum'), 0::bigint, 'the old hand-made vacuum job is gone');

SELECT * FROM finish();
ROLLBACK;
