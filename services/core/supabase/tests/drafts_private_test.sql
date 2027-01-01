-- Who can read an event, by status. Visitors read the table directly, so the
-- row policy is what keeps a draft from the site.
BEGIN;
SELECT plan(7);

INSERT INTO public.events (id, name, start_time, status) VALUES
    (9000000000001, 'test published', now() + interval '1 day', 'published'),
    (9000000000002, 'test cancelled', now() + interval '1 day', 'cancelled'),
    (9000000000003, 'test draft',     now() + interval '1 day', 'draft'),
    (9000000000004, 'test hidden',    now() + interval '1 day', 'hidden');

-- The side tables carry the name (in the slug) and the source link.
INSERT INTO public.event_slugs (slug, event_id)
SELECT 'test-slug-' || id, id FROM public.events WHERE id BETWEEN 9000000000001 AND 9000000000004 ON CONFLICT DO NOTHING;
INSERT INTO public.event_source_links (event_id, source, source_id, url)
SELECT id, 'manual', 'test-' || id, 'https://example.com/' || id FROM public.events WHERE id BETWEEN 9000000000001 AND 9000000000004;
INSERT INTO public.accounts (account_id, name, type, kind) VALUES ('t-host', 'Test host', 'facebook', 'test');
INSERT INTO public.event_organizers (event_id, account_id)
SELECT id, 't-host' FROM public.events WHERE id BETWEEN 9000000000001 AND 9000000000004;
INSERT INTO public.tags (slug, name, kind, is_canonical) VALUES ('test-tag', 'Test tag', 'topic', true);
INSERT INTO public.event_tags (event_id, tag_id)
SELECT e.id, t.id FROM public.events e, public.tags t WHERE e.id BETWEEN 9000000000001 AND 9000000000004 AND t.slug = 'test-tag';

SET LOCAL ROLE anon;
SELECT results_eq(
    $$SELECT name FROM public.events WHERE id BETWEEN 9000000000001 AND 9000000000004 ORDER BY id$$,
    $$VALUES ('test published'), ('test cancelled')$$,
    'a visitor sees published and cancelled events, never a draft or a hidden one'
);

SELECT results_eq(
    format($$SELECT DISTINCT event_id FROM public.%I WHERE event_id BETWEEN 9000000000001 AND 9000000000004 ORDER BY 1$$, side),
    $$VALUES (9000000000001::bigint), (9000000000002::bigint)$$,
    'a visitor finds no trace of a draft or a hidden event in ' || side
) FROM unnest(ARRAY['event_slugs', 'event_source_links', 'event_organizers', 'event_tags']) AS side;

SET LOCAL ROLE authenticated;
SELECT results_eq(
    $$SELECT name FROM public.events WHERE id BETWEEN 9000000000001 AND 9000000000004 ORDER BY id$$,
    $$VALUES ('test published'), ('test cancelled')$$,
    'being signed in does not change that'
);

SET LOCAL ROLE service_role;
SELECT is(
    (SELECT count(*) FROM public.events WHERE id BETWEEN 9000000000001 AND 9000000000004), 4::bigint,
    'the admin still sees all four'
);

SELECT * FROM finish();
ROLLBACK;
