-- The last-minute email (who gets it, which events, how often, and never twice) and all tech events.
-- Everything rolls back, as in event_alerts_test.sql. 4 January 2027 is a Monday.
BEGIN;
SELECT plan(57);

UPDATE public.event_alert_settings SET functions_url = 'http://127.0.0.1:9', mode = 'live', confirmations_per_day = 1000;
DELETE FROM public.event_alert_subscriptions;
DELETE FROM public.event_source_links;
DELETE FROM public.event_tags;

-- ---- helpers ----
CREATE FUNCTION pg_temp.tag(p_slug text) RETURNS bigint LANGUAGE sql AS $$ SELECT id FROM public.tags WHERE slug = p_slug $$;
CREATE FUNCTION pg_temp.sub(p_email text) RETURNS uuid LANGUAGE sql AS $$
    SELECT id FROM public.event_alert_subscriptions WHERE email = p_email $$;
CREATE FUNCTION pg_temp.status(p_email text) RETURNS text LANGUAGE sql AS $$
    SELECT status FROM public.event_alert_subscriptions WHERE email = p_email $$;
CREATE FUNCTION pg_temp.signup(p_email text, p_slugs text[], p_ip text DEFAULT gen_random_uuid()::text) RETURNS text LANGUAGE sql AS $$
    SELECT public.event_alert_subscribe(p_email, ARRAY(SELECT id FROM public.tags WHERE slug = ANY (p_slugs)), p_ip, '2026-12') $$;
-- The link in the newest email of a kind.
CREATE FUNCTION pg_temp.link(p_email text, p_purpose text) RETURNS text LANGUAGE sql AS $$
    SELECT public.event_alert_token_value(id) FROM public.event_alert_tokens
    WHERE subscription_id = pg_temp.sub(p_email) AND purpose = p_purpose ORDER BY created_at DESC, ctid DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.join_list(p_email text, p_slugs text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_temp.signup(p_email, p_slugs);
    PERFORM public.event_alert_confirm(pg_temp.link(p_email, 'confirm'));
    UPDATE public.event_alert_subscriptions SET confirmed_at = '2027-01-01' WHERE email = p_email;
END $$;
CREATE FUNCTION pg_temp.event(p_name text, p_start timestamptz, p_slugs text[], p_status text DEFAULT 'published',
                              p_url text DEFAULT 'https://luma.com/x', p_source text DEFAULT 'manual') RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE new_id bigint;
BEGIN
    INSERT INTO public.events (name, start_time, status, location) VALUES (p_name, p_start, p_status::public.event_status, 'IT Park')
    RETURNING id INTO new_id;
    INSERT INTO public.event_tags (event_id, tag_id, source) SELECT new_id, id, p_source FROM public.tags WHERE slug = ANY (p_slugs);
    IF p_url IS NOT NULL THEN
        INSERT INTO public.event_source_links (event_id, source, source_id, url) VALUES (new_id, 'luma', 'test-' || new_id, p_url);
    END IF;
    RETURN new_id;
END $$;
CREATE FUNCTION pg_temp.names(p jsonb) RETURNS text[] LANGUAGE sql AS $$
    SELECT coalesce(array_agg(i ->> 'name' ORDER BY n), '{}') FROM jsonb_array_elements(p) WITH ORDINALITY x(i, n) $$;

CREATE FUNCTION pg_temp.join_late(p_email text, p_slugs text[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_temp.join_list(p_email, p_slugs);
    UPDATE public.event_alert_subscriptions SET last_minute = true WHERE email = p_email;
END $$;
CREATE FUNCTION pg_temp.approve(p_name text) RETURNS void LANGUAGE sql AS $$
    INSERT INTO public.event_alert_approved_events (event_id) SELECT id FROM public.events WHERE name = p_name $$;
-- One run at a moment: who gets what. Everything claimed is reported as sent.
CREATE FUNCTION pg_temp.run(p_now timestamptz, p_kind text DEFAULT 'last_minute') RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE r record; got text[] := '{}';
BEGIN
    FOR r IN SELECT * FROM public.event_alert_claim_digests(50, p_now, p_kind) LOOP
        got := got || (split_part(r.email, '@', 1) || ': ' || array_to_string(pg_temp.names(r.events), ', '));
        PERFORM public.event_alert_finish_digest(r.digest_id, 'sent', 'prov');
    END LOOP;
    RETURN ARRAY(SELECT unnest(got) ORDER BY 1);
END $$;

-- ---- asking for it ----
SELECT pg_temp.signup('ana@example.com', '{ai}');
SELECT public.event_alert_confirm(pg_temp.link('ana@example.com', 'confirm'));
SELECT is((SELECT last_minute FROM public.event_alert_subscriptions WHERE email = 'ana@example.com'), false, 'nobody gets it without asking');
SELECT public.event_alert_subscribe('ana@example.com', ARRAY[pg_temp.tag('ai')], 'ip', 'v2', true);
SELECT is((SELECT last_minute FROM public.event_alert_subscriptions WHERE email = 'ana@example.com'), false, 'asking changes nothing before the link is confirmed');
SELECT is((SELECT last_minute FROM public.event_alert_claim_confirmations(10)), true, 'the confirmation email says so');
SELECT is(public.event_alert_confirm(pg_temp.link('ana@example.com', 'confirm')) ->> 'last_minute', 'true', 'confirming answers with it');
SELECT is((SELECT last_minute FROM public.event_alert_subscriptions WHERE email = 'ana@example.com'), true, 'and turns it on');
CREATE TEMP TABLE m AS SELECT public.event_alert_new_token(pg_temp.sub('ana@example.com'), 'manage', NULL, interval '1 day') AS t;
SELECT is(public.event_alert_link((SELECT t FROM m), 'manage') ->> 'last_minute', 'true', 'the manage page shows it');
UPDATE m SET t = public.event_alert_set_topics(t, ARRAY[pg_temp.tag('ai')]) ->> 'next_token';
SELECT is((SELECT last_minute FROM public.event_alert_subscriptions WHERE email = 'ana@example.com'), true, 'saving topics alone leaves it');
SELECT is(public.event_alert_set_topics((SELECT t FROM m), ARRAY[pg_temp.tag('ai')], false) ->> 'last_minute', 'false', 'and it can be turned off on its own');
DELETE FROM public.event_alert_subscriptions;

-- ---- which events, and when ----
SELECT pg_temp.join_late('bea@example.com', '{ai}');
SELECT pg_temp.join_list('cy@example.com', '{ai}');
SELECT pg_temp.event('In an hour', '2027-01-05 10:00+08', '{ai}');
SELECT pg_temp.event('Tonight', '2027-01-05 18:00+08', '{ai}');
SELECT pg_temp.event('Not my topic', '2027-01-06 18:00+08', '{web3}');
SELECT pg_temp.event('No topic', '2027-01-07 18:00+08', '{}');
SELECT pg_temp.event('Guessed topic', '2027-01-07 19:00+08', '{web3}', 'published', 'https://luma.com/x', 'auto');
SELECT pg_temp.event('Draft', '2027-01-07 18:00+08', '{ai}', 'draft');
SELECT pg_temp.event('Far off', '2027-01-08 10:00+08', '{ai}');
SELECT is(pg_temp.run('2027-01-04 09:00+08'), '{}', 'never on a Monday, the weekly email''s day');
SELECT is(pg_temp.run('2027-01-05 08:59+08'), '{}', 'not before nine');
SELECT is(pg_temp.run('2027-01-05 12:00+08'), '{}', 'not after noon');
SELECT is((SELECT count(*) FROM public.event_alert_digests), 0::bigint, 'and trying uses nothing up');
SELECT is(pg_temp.names(public.event_alert_matches(pg_temp.sub('bea@example.com'), ARRAY[pg_temp.tag('ai')], '2027-01-05 11:00+08', '2027-01-08 09:00+08', true)),
    '{Tonight}', 'an event no person gave a topic stays out until someone approves it');
SELECT pg_temp.approve('No topic');
SELECT is(pg_temp.names(public.event_alert_matches(pg_temp.sub('bea@example.com'), ARRAY[pg_temp.tag('ai')], '2027-01-05 11:00+08', '2027-01-08 09:00+08', true)),
    '{Tonight,"No topic"}', 'one approval is for one event, and a guessed topic is not enough');
SELECT pg_temp.approve('Guessed topic');
SELECT pg_temp.approve('Not my topic');
UPDATE public.event_alert_settings SET last_minute_untagged = false;
SELECT is(pg_temp.names(public.event_alert_matches(pg_temp.sub('bea@example.com'), ARRAY[pg_temp.tag('ai')], '2027-01-05 11:00+08', '2027-01-08 09:00+08')),
    '{Tonight}', 'without the untagged setting, only events in the topics');
UPDATE public.event_alert_settings SET last_minute_untagged = true;
SELECT is(pg_temp.run('2027-01-05 09:00+08'), '{"bea: Tonight, No topic, Guessed topic"}',
    'two hours to three days ahead, in the topics or with none set, and only to whoever asked');
SELECT is((SELECT events -> 1 -> 'topics' FROM public.event_alert_digests WHERE kind = 'last_minute'), '[]'::jsonb, 'an event with no topic says so');
SELECT is(pg_temp.run('2027-01-05 09:05+08'), '{}', 'once a day');
SELECT is(pg_temp.run('2027-01-06 09:00+08'), '{"bea: Far off"}', 'the next day has only what is new');

-- ---- how often ----
SELECT pg_temp.event('Third', '2027-01-08 18:00+08', '{ai}');
SELECT is(pg_temp.run('2027-01-07 09:00+08'), '{}', 'two a week at most');
SELECT pg_temp.event('Next Wednesday', '2027-01-13 18:00+08', '{ai}');
SELECT is(pg_temp.run('2027-01-11 09:00+08', 'weekly'), '{"bea: Next Wednesday","cy: Next Wednesday"}', 'the weekly email goes to both');
SELECT is(pg_temp.run('2027-01-12 09:00+08'), '{}', 'and what it held is not sent again');
SELECT is((SELECT status FROM public.event_alert_digests WHERE week_start = '2027-01-12'), 'skipped', 'nothing new means no email');
SELECT pg_temp.event('Late find', '2027-01-15 18:00+08', '{ai}');
SELECT is(pg_temp.run('2027-01-13 09:00+08'), '{"bea: Late find"}', 'a new week starts the count again');
SELECT is(pg_temp.run('2027-01-18 09:00+08', 'weekly'), '{}', 'an event sent at the last minute is not in the weekly email either');

-- ---- the day's limit ----
SELECT pg_temp.join_late('dee@example.com', '{ai}');
UPDATE public.event_alert_settings SET last_minute_per_day = 1;
SELECT pg_temp.event('Short list', '2027-01-21 18:00+08', '{ai}');
SELECT is(pg_temp.run('2027-01-19 09:00+08'), '{"dee: Short list"}', 'whoever has waited longest goes first');
SELECT is(pg_temp.run('2027-01-19 09:05+08'), '{}', 'and the limit holds for the day');
SELECT is(pg_temp.run('2027-01-20 09:00+08'), '{"bea: Short list"}', 'the next person has their turn');
UPDATE public.event_alert_settings SET last_minute_per_day = 40;

-- ---- no clear answer ----
SELECT pg_temp.event('Unclear', '2027-01-28 18:00+08', '{ai}');
DELETE FROM public.event_alert_subscriptions WHERE email <> 'dee@example.com';
CREATE TEMP TABLE u AS SELECT * FROM public.event_alert_claim_digests(10, '2027-01-26 09:00+08', 'last_minute');
SELECT is((SELECT pg_temp.names(events) FROM u), '{Unclear}', 'an email is claimed');
SELECT public.event_alert_finish_digest((SELECT digest_id FROM u), 'uncertain', p_wait => '0');
SELECT is((SELECT digest_id FROM public.event_alert_claim_digests(10, '2027-01-26 09:05+08', 'last_minute')), (SELECT digest_id FROM u), 'a retry is the same email');
SELECT public.event_alert_finish_digest((SELECT digest_id FROM u), 'uncertain', p_wait => '0');
SELECT is(pg_temp.run('2027-01-27 09:00+08'), '{}', 'what may have gone out is not sent again the next day');
SELECT pg_temp.event('unclear ', '2027-01-28 19:00+08', '{ai}');
SELECT is(pg_temp.run('2027-01-28 09:00+08'), '{}', 'nor is a second listing of the same event');
SELECT public.event_alert_provider_report('failed', (SELECT digest_id FROM u));

-- ---- turning it off, and everyone else ----
SELECT pg_temp.event('After', '2027-02-04 18:00+08', '{ai}');
UPDATE public.event_alert_subscriptions SET last_minute = false;
SELECT is(pg_temp.run('2027-02-02 09:00+08'), '{}', 'turning it off stops it');
SELECT is((public.event_alert_metrics() -> 'last_minute' ->> 'subscribers')::int, 0, 'and the admin counts it');
SELECT is(jsonb_array_length(public.event_alert_metrics() -> 'weeks'), 0, 'the weekly numbers leave out last-minute emails');
SELECT throws_ok($$SELECT * FROM public.event_alert_claim_digests(1, now(), 'other')$$, NULL, NULL, 'no other kind');
UPDATE public.event_alert_settings SET mode = 'off';
UPDATE public.event_alert_subscriptions SET last_minute = true;
SELECT is(pg_temp.run('2027-02-02 09:00+08'), '{}', 'off means off');
SELECT is((SELECT schedule FROM cron.job WHERE jobname = 'send-last-minute-event-alerts'), '*/5 1-3 * * 0,2-6', 'every day but Monday, from 9:00 AM in Manila');
-- ---- all tech events ----
DELETE FROM public.events;
UPDATE public.event_alert_settings SET mode = 'live';
DELETE FROM public.event_alert_subscriptions;
SELECT is(public.event_alert_subscribe('fe@example.com', '{}', 'ip', 'v2', false, true), 'ok', 'all events needs no topic');
SELECT is((SELECT all_events FROM public.event_alert_claim_confirmations(10)), true, 'the confirmation email says so');
SELECT is(public.event_alert_confirm(pg_temp.link('fe@example.com', 'confirm')) ->> 'all_events', 'true', 'confirming answers with it');
UPDATE public.event_alert_subscriptions SET confirmed_at = '2027-01-01';
SELECT pg_temp.event('Tagged', '2027-02-20 18:00+08', '{web3}');
SELECT pg_temp.event('Untagged', '2027-02-21 18:00+08', '{}');
SELECT pg_temp.event('Hidden', '2027-02-21 18:00+08', '{ai}', 'hidden');
SELECT pg_temp.event('Guessed', '2027-02-22 18:00+08', '{ai}', 'published', 'https://luma.com/x', 'auto');
CREATE FUNCTION pg_temp.fe() RETURNS text[] LANGUAGE sql AS $$
    SELECT pg_temp.names(public.event_alert_matches(pg_temp.sub('fe@example.com'), '{}', '2027-02-08 09:00+08', p_all => true)) $$;
SELECT is(pg_temp.fe(), '{Tagged}', 'all tech events leaves out what nobody gave a topic or approved');
SELECT pg_temp.approve('Untagged');
SELECT is(pg_temp.fe(), '{Tagged,Untagged}', 'and lets it in once approved');
DELETE FROM public.event_alert_approved_events;
SELECT is(pg_temp.fe(), '{Tagged}', 'until the approval is taken back');
SELECT pg_temp.approve('Untagged');
SELECT pg_temp.approve('Hidden');
SELECT is(pg_temp.fe(), '{Tagged,Untagged}', 'an approval does not publish a hidden event');
SELECT pg_temp.event('Merged', '2027-02-23 18:00+08', '{}');
SELECT public.event_alert_merge_event((SELECT id FROM public.events WHERE name = 'Untagged'), (SELECT id FROM public.events WHERE name = 'Merged'));
SELECT is(pg_temp.fe(), '{Tagged,Untagged}', 'merging events does not approve the one that is kept');
SELECT is((public.event_alert_metrics() ->> 'all_events')::int, 1, 'the admin counts them');
SELECT pg_temp.join_list('gil@example.com', '{web3}');
SELECT is(pg_temp.run('2027-02-08 09:00+08', 'weekly'), '{"fe: Tagged, Untagged","gil: Tagged"}', 'every event for one, only the topic for the other');
SELECT is((SELECT events -> 0 -> 'topics' FROM public.event_alert_digests WHERE subscription_id = pg_temp.sub('fe@example.com')), '["Web3"]'::jsonb, 'with the topics it has');
UPDATE m SET t = public.event_alert_new_token(pg_temp.sub('fe@example.com'), 'manage', NULL, interval '1 day');
SELECT is(public.event_alert_set_topics((SELECT t FROM m), ARRAY[pg_temp.tag('ai')]) ->> 'all_events', 'false', 'picking topics turns all events off');
UPDATE m SET t = public.event_alert_new_token(pg_temp.sub('fe@example.com'), 'manage', NULL, interval '1 day');
SELECT is(public.event_alert_set_topics((SELECT t FROM m), ARRAY[pg_temp.tag('ai')], NULL, true) ->> 'state', 'saved', 'and it can be turned on again');
SELECT is((SELECT all_events::text || count(st.tag_id) FROM public.event_alert_subscriptions s LEFT JOIN public.event_alert_subscription_tags st ON st.subscription_id = s.id
           WHERE email = 'fe@example.com' GROUP BY all_events), 'true0', 'which replaces the topics');
SELECT is((SELECT relrowsecurity FROM pg_class WHERE oid = 'public.event_alert_approved_events'::regclass), true, 'approvals have row security');
SET LOCAL ROLE anon;
SELECT throws_ok('SELECT * FROM public.event_alert_approved_events', '42501', NULL, 'a visitor cannot see approvals');
SELECT throws_ok('INSERT INTO public.event_alert_approved_events (event_id) VALUES (1)', '42501', NULL, 'or approve an event');
SET LOCAL ROLE authenticated;
SELECT throws_ok('INSERT INTO public.event_alert_approved_events (event_id) VALUES (1)', '42501', NULL, 'nor can someone signed in');
SELECT throws_ok($$SELECT * FROM public.event_alert_claim_digests(10, now(), 'last_minute')$$, '42501', NULL, 'a visitor cannot claim one');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
