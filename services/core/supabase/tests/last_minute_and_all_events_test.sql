-- The last-minute email (who gets it, which events, how often, and never twice) and all tech events.
-- Everything rolls back, as in event_alerts_test.sql. 4 January 2027 is a Monday.
BEGIN;
SELECT plan(95);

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
    -- Like the admin, which records the title with the topics.
    INSERT INTO public.event_alert_approved_events (event_id, title) SELECT new_id, p_name WHERE public.event_alert_has_topic(new_id);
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
    INSERT INTO public.event_alert_approved_events (event_id, title, without_topic)
    SELECT id, name, NOT public.event_alert_has_topic(id) FROM public.events WHERE name = p_name
    ON CONFLICT (event_id) DO UPDATE SET title = EXCLUDED.title, without_topic = EXCLUDED.without_topic $$;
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
DELETE FROM public.event_alert_approved_events WHERE without_topic;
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
-- ---- an approval is for a title ----
DELETE FROM public.events;
DELETE FROM public.event_alert_subscriptions;
SELECT pg_temp.join_list('hal@example.com', '{web3}');
UPDATE public.event_alert_subscriptions SET all_events = true, last_minute = true;
CREATE FUNCTION pg_temp.hal(p_late boolean DEFAULT false) RETURNS text[] LANGUAGE sql AS $$
    SELECT pg_temp.names(public.event_alert_matches(pg_temp.sub('hal@example.com'), '{}', '2027-02-08 09:00+08', p_all => NOT p_late, p_untagged => p_late)) $$;
CREATE FUNCTION pg_temp.rename(p_from text, p_to text) RETURNS void LANGUAGE sql AS $$ UPDATE public.events SET name = p_to WHERE name = p_from $$;
CREATE TEMP TABLE h (digest_id uuid, events jsonb);
CREATE FUNCTION pg_temp.claim(p_now timestamptz, p_kind text) RETURNS text[] LANGUAGE sql AS $$
    TRUNCATE h; INSERT INTO h SELECT c.digest_id, c.events FROM public.event_alert_claim_digests(10, p_now, p_kind) c;
    SELECT pg_temp.names((SELECT events FROM h)) $$;
CREATE FUNCTION pg_temp.state() RETURNS text LANGUAGE sql AS $$
    SELECT status || ' ' || attempts FROM public.event_alert_digests WHERE id = (SELECT digest_id FROM h) $$;
SELECT pg_temp.event('Meetup', '2027-02-10 18:00+08', '{}');
SELECT pg_temp.event('Topic', '2027-02-11 08:00+08', '{web3}');
SELECT pg_temp.approve('Meetup');
SELECT pg_temp.rename('Meetup', E'  Meetup\n');
SELECT is(pg_temp.hal(), ARRAY[E'  Meetup\n', 'Topic'], 'spaces around a title change nothing');
SELECT is((SELECT a.title_changed FROM public.event_alert_approved_events a WHERE a.without_topic), false, 'and the admin is told so');
SELECT pg_temp.rename(E'  Meetup\n', 'Meetup at noon');
SELECT is(pg_temp.hal(), '{Topic}', 'a new title needs a new approval, for all tech events');
SELECT is(pg_temp.hal(true), '{}', 'and for last-minute emails');
SELECT is((SELECT a.title_changed FROM public.event_alert_approved_events a WHERE a.without_topic), true, 'the admin can say why');
SELECT pg_temp.rename('Meetup at noon', 'meetup');
SELECT is(pg_temp.hal(), '{Topic}', 'another capital letter is a new title too');
SELECT pg_temp.approve('meetup');
SELECT is(pg_temp.hal(), '{meetup,Topic}', 'approving the new title lets it in');
SELECT pg_temp.rename('Topic', 'Topic, renamed');
SELECT is(pg_temp.hal(), '{meetup}', 'an event with a topic waits for approval of its new title too, for all tech events');
CREATE FUNCTION pg_temp.by_topic(p_late boolean DEFAULT false) RETURNS text[] LANGUAGE sql AS $$
    SELECT pg_temp.names(public.event_alert_matches(pg_temp.sub('hal@example.com'), ARRAY[pg_temp.tag('web3')], '2027-02-08 09:00+08',
        CASE WHEN p_late THEN '2027-02-12'::timestamptz ELSE 'infinity' END, p_late)) $$;
SELECT is(pg_temp.by_topic(), '{}', 'and for people who picked the topic');
SELECT is(pg_temp.by_topic(true), '{meetup}', 'and for their last-minute email');
SELECT is((SELECT count(*) FROM public.event_tags et JOIN public.events e ON e.id = et.event_id WHERE e.name = 'Topic, renamed'), 1::bigint, 'it keeps its topic');
SELECT pg_temp.approve('Topic, renamed');
SELECT is(pg_temp.hal(), '{meetup,"Topic, renamed"}', 'and is back once the new title is approved');
SELECT is(pg_temp.by_topic(), '{"Topic, renamed"}', 'for both');

-- The title changes after the email was put together.
SELECT is(pg_temp.claim('2027-02-08 09:00+08', 'weekly'), '{meetup,"Topic, renamed"}', 'a weekly email is claimed');
SELECT is(public.event_alert_may_send((SELECT digest_id FROM h)), true, 'and may be sent as it is');
SELECT pg_temp.rename('Topic, renamed', 'Topic');
SELECT is(public.event_alert_may_send((SELECT digest_id FROM h)), false, 'but not once an event with a topic is renamed');
UPDATE public.event_alert_digests SET next_attempt_at = '2027-02-08 09:00+08' WHERE id = (SELECT digest_id FROM h);
SELECT is(pg_temp.claim('2027-02-08 09:02+08', 'weekly'), '{meetup}', 'it is put together again without it');
SELECT pg_temp.approve('Topic');
SELECT public.event_alert_finish_digest((SELECT digest_id FROM h), 'deferred', p_wait => '0');
UPDATE public.event_alert_digests SET next_attempt_at = '2027-02-08 09:00+08' WHERE id = (SELECT digest_id FROM h);
SELECT is(pg_temp.claim('2027-02-08 09:03+08', 'weekly'), '{meetup,Topic}', 'and with it once approved');
SELECT pg_temp.rename('meetup', 'Changed');
SELECT is(public.event_alert_may_send((SELECT digest_id FROM h)), false, 'nor once an event without a topic is renamed');
SELECT is(pg_temp.state(), 'retry 0', 'it goes back, and no try is used up');
UPDATE public.event_alert_digests SET next_attempt_at = '2027-02-08 09:00+08' WHERE id = (SELECT digest_id FROM h);
SELECT is(pg_temp.claim('2027-02-08 09:05+08', 'weekly'), '{Topic}', 'to be put together again without that event');
SELECT pg_temp.approve('Changed');
SELECT public.event_alert_finish_digest((SELECT digest_id FROM h), 'deferred', p_wait => '0');
UPDATE public.event_alert_digests SET next_attempt_at = '2027-02-08 09:00+08' WHERE id = (SELECT digest_id FROM h);
SELECT is(pg_temp.claim('2027-02-08 09:10+08', 'weekly'), '{Changed,Topic}', 'a later try has it again once approved');
SELECT pg_temp.rename('Changed', 'Third');
SELECT pg_temp.approve('Third');
SELECT is(public.event_alert_may_send((SELECT digest_id FROM h)), false, 'approving a newer title does not let the old one out');
DELETE FROM public.event_alert_digests;

-- No clear answer, so the content is frozen.
SELECT is(pg_temp.claim('2027-02-09 09:00+08', 'last_minute'), '{Third,Topic}', 'a last-minute email is claimed');
SELECT public.event_alert_finish_digest((SELECT digest_id FROM h), 'uncertain', p_wait => '0');
UPDATE public.event_alert_digests SET next_attempt_at = '2027-02-09 09:00+08';
SELECT pg_temp.rename('Third', 'Fourth');
SELECT is(pg_temp.claim('2027-02-09 09:05+08', 'last_minute'), '{Third,Topic}', 'its retry has the same content');
SELECT is(public.event_alert_may_send((SELECT digest_id FROM h)), false, 'so it is not sent again after a title changed');
SELECT is(pg_temp.state(), 'failed 2', 'and is given up');
DELETE FROM public.event_alert_digests;

-- Merging and deleting.
SELECT pg_temp.approve('Fourth');
SELECT is(pg_temp.claim('2027-02-09 09:00+08', 'last_minute'), '{Fourth,Topic}', 'claimed again');
DELETE FROM public.events WHERE name = 'Fourth';
SELECT is(public.event_alert_may_send((SELECT digest_id FROM h)), false, 'an approved event that is gone, as after a merge, is not sent');
DELETE FROM public.event_alert_digests;
SELECT is(pg_temp.hal(), '{Topic}', 'the one with a topic is still there');
DELETE FROM public.event_tags;
SELECT is(pg_temp.hal(), '{}', 'taking its topics away does not leave it approved without one');
SELECT pg_temp.event('Copy', '2027-02-12 18:00+08', '{web3}');
CREATE FUNCTION pg_temp.merge(p_from text, p_into text) RETURNS void LANGUAGE sql AS $$
    SELECT public.event_alert_merge_event((SELECT id FROM public.events WHERE name = p_from), (SELECT id FROM public.events WHERE name = p_into)) $$;
SELECT pg_temp.event('Other title', '2027-02-13 18:00+08', '{}');
SELECT pg_temp.merge('Copy', 'Other title');
SELECT is(pg_temp.by_topic(), '{Copy}', 'merging gives the kept event the topics, not the approval of another title');
SELECT pg_temp.event(' Copy ', '2027-02-14 18:00+08', '{}');
SELECT pg_temp.merge('Copy', ' Copy ');
SELECT is(pg_temp.by_topic(), '{Copy," Copy "}', 'with the same title, the approval comes along');
SELECT pg_temp.rename(' Copy ', 'Copy, renamed');
SELECT pg_temp.merge('Copy', 'Copy, renamed');
SELECT is(pg_temp.by_topic(), '{Copy}', 'and a title changed since is not approved by merging again');

-- What the admin page says is waiting.
DELETE FROM public.events;
SELECT is(public.event_alert_metrics() -> 'waiting', '{"title_changed": 0, "never_approved": 0}', 'nothing is waiting');
SELECT pg_temp.event('A', now() + interval '400 days', '{web3}');
SELECT pg_temp.event('B', now() + interval '2 days', '{}');
SELECT pg_temp.approve('B');
SELECT pg_temp.event('Never looked at', now() + interval '2 days', '{}');
SELECT pg_temp.event('Past', now() - interval '2 days', '{web3}');
SELECT pg_temp.event('Draft', now() + interval '2 days', '{web3}', 'draft');
UPDATE public.events SET name = name || ', renamed';
SELECT is(public.event_alert_metrics() -> 'waiting', '{"title_changed": 2, "never_approved": 0}', 'upcoming events with a changed title are, however far ahead');
DELETE FROM public.event_alert_approved_events;
SELECT is(public.event_alert_metrics() -> 'waiting', '{"title_changed": 0, "never_approved": 1}', 'and one with topics whose title nobody approved');
SELECT throws_ok('INSERT INTO public.event_alert_approved_events (event_id) SELECT id FROM public.events', '23502', NULL, 'there is no approval without a title');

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
