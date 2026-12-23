-- Who can read an event, by status. Visitors read the table directly, so the
-- row policy is what keeps a draft from the site.
BEGIN;
SELECT plan(3);

INSERT INTO public.events (id, name, start_time, status) VALUES
    (9000000000001, 'test published', now() + interval '1 day', 'published'),
    (9000000000002, 'test cancelled', now() + interval '1 day', 'cancelled'),
    (9000000000003, 'test draft',     now() + interval '1 day', 'draft'),
    (9000000000004, 'test hidden',    now() + interval '1 day', 'hidden');

SET LOCAL ROLE anon;
SELECT results_eq(
    $$SELECT name FROM public.events WHERE name LIKE 'test %' ORDER BY id$$,
    $$VALUES ('test published'), ('test cancelled')$$,
    'a visitor sees published and cancelled events, never a draft or a hidden one'
);

SET LOCAL ROLE authenticated;
SELECT results_eq(
    $$SELECT name FROM public.events WHERE name LIKE 'test %' ORDER BY id$$,
    $$VALUES ('test published'), ('test cancelled')$$,
    'being signed in does not change that'
);

SET LOCAL ROLE service_role;
SELECT is(
    (SELECT count(*) FROM public.events WHERE name LIKE 'test %'), 4::bigint,
    'the admin still sees all four'
);

SELECT * FROM finish();
ROLLBACK;
