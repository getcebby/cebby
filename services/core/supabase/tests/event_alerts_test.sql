-- The weekly email digest: sign-up, confirmation, which events go in, and sending once.
-- Everything rolls back, so nothing queued for pg_net ever leaves. functions_url is
-- pointed away from production all the same.
BEGIN;
SELECT plan(111);

UPDATE public.event_alert_settings SET functions_url = 'http://127.0.0.1:9';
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

-- ---- it ships switched off ----
SELECT is((SELECT mode FROM public.event_alert_settings), 'off', 'it lands switched off');
SELECT is(pg_temp.signup('ana@example.com', '{ai}'), 'closed', 'no sign-ups while off');
SELECT is((SELECT count(*) FROM public.event_alert_subscriptions), 0::bigint, 'and nothing is stored');
SELECT is(public.event_alert_signup_state() ->> 'mode', 'off', 'the site is told so');
SELECT ok(public.event_alert_signup_state() -> 'topics' @> '[{"name":"AI & Machine Learning"},{"name":"JavaScript & Web"},{"name":"Open Source"}]',
    'the three topics named in the issue exist');
SELECT is((SELECT count(*) FROM jsonb_array_elements(public.event_alert_signup_state() -> 'topics') t WHERE t ->> 'name' IN ('Free', 'Workshop', 'Beginner')),
    0::bigint, 'only topics are offered, not formats or levels');

-- ---- test mode ----
UPDATE public.event_alert_settings SET mode = 'test', test_recipients = '{Tester@Example.com}';
SELECT is(pg_temp.signup('stranger@example.com', '{ai}'), 'ok', 'test mode answers a stranger the same way');
SELECT is(pg_temp.sub('stranger@example.com'), NULL, 'but stores nothing for them');
SELECT is(pg_temp.signup(' TESTER@example.com ', '{ai}'), 'ok', 'a test address signs up, however it is typed');
SELECT is((SELECT array_agg(email) FROM public.event_alert_claim_confirmations(10)), '{tester@example.com}', 'and gets its confirmation');
SELECT public.event_alert_confirm(pg_temp.link('tester@example.com', 'confirm'));
SELECT pg_temp.event('Test mode event', '2027-02-01 10:00+08', '{ai}');
SELECT is((SELECT array_agg(email) FROM public.event_alert_claim_digests(10, '2027-01-06 15:00+08')), '{tester@example.com}',
    'a test digest can run on any day');
UPDATE public.event_alert_settings SET test_recipients = '{}';
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-13 15:00+08')), 0::bigint,
    'an address taken off the list gets nothing');
DELETE FROM public.events WHERE name = 'Test mode event';
DELETE FROM public.event_alert_subscriptions;
UPDATE public.event_alert_settings SET mode = 'live', confirmations_per_day = 1000;

-- ---- signing up ----
SELECT is(pg_temp.signup('not-an-address', '{ai}'), 'invalid', 'an address has to look like one');
SELECT is(pg_temp.signup('a@b.com,c@d.com', '{ai}'), 'invalid', 'one address only');
SELECT is(pg_temp.signup('ana@example.com', '{}'), 'invalid', 'at least one topic');
SELECT is(pg_temp.signup('ana@example.com', '{free}'), 'invalid', 'and a real topic');
SELECT is(public.event_alert_subscribe('ana@example.com', ARRAY[pg_temp.tag('ai')], 'ip', NULL), 'invalid', 'consent is recorded or refused');

SELECT is(pg_temp.signup('ana@example.com', '{ai}'), 'ok', 'a sign-up');
SELECT is(pg_temp.status('ana@example.com'), 'pending', 'waits for the confirmation');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 09:00+08')), 0::bigint, 'an unconfirmed address is never sent a digest');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.event_alert_tokens WHERE token_hash = pg_temp.link('ana@example.com', 'confirm')),
    'the token in the link is not what is stored');

-- Looking is not confirming: mail scanners open every link.
SELECT is(public.event_alert_link(pg_temp.link('ana@example.com', 'confirm'), 'confirm') ->> 'state', 'ready', 'the page can look at a link');
SELECT is(pg_temp.status('ana@example.com'), 'pending', 'and looking confirms nothing');
SELECT is(public.event_alert_link(pg_temp.link('ana@example.com', 'confirm'), 'confirm') ->> 'email', 'a•••@example.com', 'the page shows a masked address');
SELECT is(public.event_alert_link(pg_temp.link('ana@example.com', 'confirm'), 'manage') ->> 'state', 'unknown', 'a link works only for its purpose');
SELECT is(public.event_alert_set_topics(pg_temp.link('ana@example.com', 'confirm'), ARRAY[pg_temp.tag('ai')]) ->> 'state', 'unknown', 'a confirm link cannot change topics');
SELECT is(public.event_alert_confirm('nonsense') ->> 'state', 'unknown', 'a made-up token does nothing');

SELECT is(public.event_alert_confirm(pg_temp.link('ana@example.com', 'confirm')) ->> 'state', 'confirmed', 'confirming');
SELECT is((SELECT status || ' ' || consent_version FROM public.event_alert_subscriptions WHERE email = 'ana@example.com'), 'active 2026-12', 'makes it active, with the consent version');
SELECT is(public.event_alert_confirm(pg_temp.link('ana@example.com', 'confirm')) ->> 'state', 'used', 'once');

-- Someone else typing an active address changes nothing until its owner agrees.
SELECT is(pg_temp.signup('ana@example.com', '{web3}'), 'ok', 'signing up again answers the same');
SELECT is((SELECT array_agg(t.slug) FROM public.event_alert_subscription_tags st JOIN public.tags t ON t.id = st.tag_id WHERE subscription_id = pg_temp.sub('ana@example.com')),
    '{ai}', 'and leaves the topics alone');
SELECT is(pg_temp.status('ana@example.com'), 'active', 'and the subscription');
SELECT public.event_alert_confirm(pg_temp.link('ana@example.com', 'confirm'));
SELECT is((SELECT array_agg(t.slug) FROM public.event_alert_subscription_tags st JOIN public.tags t ON t.id = st.tag_id WHERE subscription_id = pg_temp.sub('ana@example.com')),
    '{web3}', 'until the new link is confirmed');

-- Limits.
SELECT is((SELECT array_agg(pg_temp.signup('bea@example.com', '{ai}')) FROM generate_series(1, 5)), '{ok,ok,ok,ok,ok}', 'five sign-ups for one address all say ok');
SELECT is((SELECT count(*) FROM public.event_alert_tokens WHERE subscription_id = pg_temp.sub('bea@example.com')), 3::bigint, 'but it is emailed three times a day at most');
SELECT is((SELECT array_agg(DISTINCT pg_temp.signup('v' || n || '@example.com', '{ai}', 'one-ip')) FROM generate_series(1, 5) n), '{ok}', 'five from one place that nobody confirmed');
SELECT is(pg_temp.signup('v6@example.com', '{ai}', 'one-ip'), 'slow_down', 'then no more');
SELECT is((SELECT count(*) FROM public.event_alert_tokens WHERE subscription_id = pg_temp.sub('v6@example.com')), 0::bigint, 'and no email');
UPDATE public.event_alert_signup_attempts SET created_at = now() - interval '2 hours' WHERE created_at = now();
SELECT is(pg_temp.signup('v6@example.com', '{ai}', 'one-ip'), 'slow_down', 'also an hour later');
SELECT public.event_alert_confirm(pg_temp.link('v1@example.com', 'confirm'));
SELECT is(pg_temp.signup('v6@example.com', '{ai}', 'one-ip'), 'ok', 'confirming one makes room for the next');
-- People who share a connection, each confirming their own.
CREATE FUNCTION pg_temp.shared(p_from int, p_to int) RETURNS text[] LANGUAGE plpgsql AS $$
DECLARE got text[] := '{}';
BEGIN
    FOR n IN p_from..p_to LOOP
        got := got || pg_temp.signup('w' || n || '@example.com', '{ai}', 'venue');
        PERFORM public.event_alert_confirm(pg_temp.link('w' || n || '@example.com', 'confirm'));
    END LOOP;
    RETURN ARRAY(SELECT DISTINCT unnest(got));
END $$;
SELECT is(pg_temp.shared(1, 10), '{ok}', 'ten an hour when each is confirmed');
SELECT is(pg_temp.shared(11, 11), '{slow_down}', 'and not eleven');
UPDATE public.event_alert_signup_attempts SET created_at = now() - interval '2 hours' WHERE created_at = now();
SELECT is(pg_temp.shared(11, 20), '{ok}', 'ten more the next hour');
UPDATE public.event_alert_signup_attempts SET created_at = now() - interval '2 hours' WHERE created_at = now();
SELECT is(pg_temp.shared(21, 21), '{slow_down}', 'and twenty a day, confirmed or not');
-- One network, with a new address each time.
SELECT is((SELECT array_agg(DISTINCT pg_temp.signup('x' || n || '@example.com', '{ai}', '2001:0db8:0001:' || lpad(to_hex(n), 4, '0') || '::/64')) FROM generate_series(1, 10) n),
    '{ok}', 'ten a day from one IPv6 network');
SELECT is(pg_temp.signup('x11@example.com', '{ai}', '2001:0db8:0001:00ff::/64'), 'slow_down', 'then no more, whatever the address in it');
SELECT is(pg_temp.signup('x11@example.com', '{ai}', '2001:0db8:0002:0001::/64'), 'ok', 'while another network can still sign up');
SELECT is((SELECT array_agg(DISTINCT pg_temp.signup('y' || n || '@example.com', '{ai}', '203.0.113.' || n)) FROM generate_series(1, 10) n),
    '{ok}', 'the same for IPv4');
SELECT is(pg_temp.signup('y11@example.com', '{ai}', '203.0.113.200') || ' ' || pg_temp.signup('y11@example.com', '{ai}', '198.51.100.7'), 'slow_down ok', 'by its first three numbers');
-- Someone who already gets the email gets one confirmation at a time.
SELECT is(pg_temp.signup('v1@example.com', '{ai}') || ' ' || pg_temp.signup('v1@example.com', '{web3}'), 'ok ok', 'signing up a subscriber again and again says ok');
SELECT is((SELECT count(*) FROM public.event_alert_tokens WHERE subscription_id = pg_temp.sub('v1@example.com') AND used_at IS NULL), 1::bigint,
    'but sends one confirmation, not one each time');
UPDATE public.event_alert_tokens SET send_status = 'failed' WHERE subscription_id = pg_temp.sub('v1@example.com') AND used_at IS NULL;
SELECT pg_temp.signup('v1@example.com', '{web3}');
SELECT is((SELECT count(*) FROM public.event_alert_tokens WHERE subscription_id = pg_temp.sub('v1@example.com') AND used_at IS NULL AND send_status <> 'failed'), 1::bigint,
    'and one that could not be sent does not stand in the way');
SELECT ok(NOT EXISTS (SELECT 1 FROM public.event_alert_signup_attempts WHERE ip_hash || network_hash !~ '^[0-9a-f]{128}$'), 'the IP address itself is not stored');
UPDATE public.event_alert_settings SET confirmations_per_day = 1;
SELECT is(pg_temp.signup('late@example.com', '{ai}'), 'busy', 'the day''s limit stops everyone alike');
UPDATE public.event_alert_settings SET confirmations_per_day = 1000;
UPDATE public.event_alert_tokens SET expires_at = now() WHERE subscription_id = pg_temp.sub('bea@example.com');
SELECT is(public.event_alert_confirm(pg_temp.link('bea@example.com', 'confirm')) ->> 'state', 'expired', 'an old link has expired');
SELECT is(pg_temp.status('bea@example.com'), 'pending', 'and activates nothing');
DELETE FROM public.event_alert_subscriptions;

-- ---- sending confirmations ----
SELECT pg_temp.signup('cy@example.com', '{ai,web3}');
CREATE TEMP TABLE c AS SELECT * FROM public.event_alert_claim_confirmations(10);
SELECT is((SELECT topics FROM c), '{"AI & Machine Learning",Web3}', 'the email names the topics');
SELECT is((SELECT token FROM c), pg_temp.link('cy@example.com', 'confirm'), 'and carries the working link');
SELECT is((SELECT count(*) FROM public.event_alert_claim_confirmations(10)), 0::bigint, 'a claimed email is not handed out twice');
SELECT throws_ok($$SELECT public.event_alert_finish_confirmation((SELECT token_id FROM c), 'sent')$$, NULL, NULL, 'nothing is sent without the provider''s id');
SELECT public.event_alert_finish_confirmation((SELECT token_id FROM c), 'uncertain', p_wait => '0');
SELECT is((SELECT token FROM public.event_alert_claim_confirmations(10)), (SELECT token FROM c), 'a retry carries the same link');
SELECT public.event_alert_finish_confirmation((SELECT token_id FROM c), 'sent', 'prov-1');
SELECT is((SELECT send_status || ' ' || provider_id FROM public.event_alert_tokens WHERE id = (SELECT token_id FROM c)), 'sent prov-1', 'then it is sent');
DELETE FROM public.event_alert_subscriptions;

-- ---- which events ----
-- Monday, 4 January 2027.
SELECT pg_temp.join_list('dee@example.com', '{ai,web3}');
SELECT pg_temp.event('Later AI', '2027-03-01 18:00+08', '{ai}');
SELECT pg_temp.event('Both topics', '2027-01-09 18:00+08', '{ai,web3}');
SELECT pg_temp.event('Design only', '2027-01-09 18:00+08', '{design}');
SELECT pg_temp.event('Over', '2027-01-03 18:00+08', '{ai}');
SELECT pg_temp.event('Draft', '2027-01-09 18:00+08', '{ai}', 'draft');
SELECT pg_temp.event('Hidden', '2027-01-09 18:00+08', '{ai}', 'hidden');
SELECT pg_temp.event('Cancelled', '2027-01-09 18:00+08', '{ai}', 'cancelled');
SELECT pg_temp.event('No link', '2027-01-09 18:00+08', '{ai}', 'published', NULL);
SELECT pg_temp.event('Guessed topic', '2027-01-09 18:00+08', '{ai}', 'published', 'https://luma.com/x', 'auto');
SELECT pg_temp.event(' both TOPICS ', '2027-01-09 19:00+08', '{ai}');
CREATE FUNCTION pg_temp.matches(p_email text, p_now timestamptz) RETURNS jsonb LANGUAGE sql AS $$
    SELECT public.event_alert_matches(pg_temp.sub(p_email), ARRAY(SELECT tag_id FROM public.event_alert_subscription_tags WHERE subscription_id = pg_temp.sub(p_email)), p_now) $$;
SELECT is(pg_temp.names(pg_temp.matches('dee@example.com', '2027-01-04 09:00+08')), '{"Both topics","Later AI"}',
    'published, ahead, checkable, in a topic a person set, soonest first, each once');
SELECT is(pg_temp.matches('dee@example.com', '2027-01-04 09:00+08') -> 0 -> 'topics', '["AI & Machine Learning", "Web3"]'::jsonb, 'with the topics that matched');
SELECT is(pg_temp.matches('dee@example.com', '2027-01-04 09:00+08') -> 0 ->> 'place', 'IT Park', 'and the place');
SELECT is(pg_temp.matches('dee@example.com', '2027-01-04 09:00+08') -> 0 ->> 'source_url', 'https://luma.com/x', 'and the source');

-- ---- when ----
SELECT is((SELECT opens_at FROM public.event_alert_week('2027-01-06 12:00+08')), '2027-01-04 01:00+00'::timestamptz, 'the week opens Monday 9:00 AM in Manila');
SELECT is((SELECT week_start FROM public.event_alert_week('2027-01-03 23:59+08')), '2026-12-28'::date, 'Sunday night in Manila is still last week');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 08:59+08')), 0::bigint, 'not before nine');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 21:00+08')), 0::bigint, 'not late in the evening');
SELECT is((SELECT count(*) FROM public.event_alert_digests), 0::bigint, 'and trying early uses nothing up');

-- ---- sending once ----
CREATE TEMP TABLE d AS SELECT * FROM public.event_alert_claim_digests(10, '2027-01-04 09:00+08');
SELECT is((SELECT array_agg(email) FROM d), '{dee@example.com}', 'Monday at nine');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 09:00+08')), 0::bigint, 'a second run at once gets nothing');
SELECT is((SELECT count(*) FROM public.event_alert_delivered_events), 0::bigint, 'claiming is not sending');
SELECT is(public.event_alert_link((SELECT manage_token FROM d), 'manage') ->> 'state', 'ready', 'the manage link works');
SELECT is(public.event_alert_link((SELECT unsubscribe_token FROM d), 'unsubscribe') ->> 'state', 'ready', 'the unsubscribe link works');
SELECT throws_ok($$SELECT public.event_alert_finish_digest((SELECT digest_id FROM d), 'sent')$$, NULL, NULL, 'a digest is not sent without the provider''s id');

-- Refused for now: picks again, because nothing went out.
SELECT public.event_alert_finish_digest((SELECT digest_id FROM d), 'deferred', p_error => 'quota', p_wait => '0');
SELECT is((SELECT status || ' ' || attempts FROM public.event_alert_digests), 'retry 0', 'a quota refusal does not count as a try');
UPDATE public.events SET status = 'cancelled' WHERE name = 'Later AI';
SELECT is((SELECT pg_temp.names(events) FROM public.event_alert_claim_digests(10, '2027-01-04 09:05+08')), '{"Both topics"}', 'and an event cancelled meanwhile is left out');
-- No clear answer: exactly the same email again, or the provider can't match it to the first.
UPDATE public.events SET status = 'published' WHERE name = 'Later AI';
SELECT public.event_alert_finish_digest((SELECT digest_id FROM d), 'uncertain', p_error => 'timeout', p_wait => '0');
CREATE TEMP TABLE again AS SELECT * FROM public.event_alert_claim_digests(10, '2027-01-04 09:10+08');
SELECT is((SELECT pg_temp.names(events) FROM again), '{"Both topics"}', 'an uncertain email is retried with the same events');
SELECT is((SELECT digest_id::text || manage_token || unsubscribe_token FROM again), (SELECT digest_id::text || manage_token || unsubscribe_token FROM d), 'the same id and the same links');
-- A run that died without reporting back.
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 09:19+08')), 0::bigint, 'a run gets ten minutes');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 09:21+08')), 1::bigint, 'then its email is taken over');
SELECT public.event_alert_finish_digest((SELECT digest_id FROM d), 'sent', 'prov-2');
SELECT is((SELECT status || ' ' || provider_id FROM public.event_alert_digests), 'sent prov-2', 'sent');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-04 12:00+08')), 0::bigint, 'once a week');
SELECT is((SELECT array_agg(e.name) FROM public.event_alert_delivered_events x JOIN public.events e ON e.id = x.event_id), '{"Both topics"}', 'what it held is remembered');

-- The next week.
SELECT is((SELECT pg_temp.names(events) FROM public.event_alert_claim_digests(10, '2027-01-11 09:00+08')), '{"Later AI"}', 'last week''s events, and same-day copies of them, are not sent again');
SELECT is(public.event_alert_provider_report('delivered', (SELECT id FROM public.event_alert_digests WHERE week_start = '2027-01-11'), 'prov-3'), 'ok', 'a delivery report');
SELECT is((SELECT status FROM public.event_alert_digests WHERE week_start = '2027-01-11'), 'sent', 'settles an email with no answer');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-18 09:00+08')), 0::bigint, 'nothing new means no email');
SELECT is((SELECT status FROM public.event_alert_digests WHERE week_start = '2027-01-18'), 'skipped', 'and the week is recorded as skipped');

-- A merged duplicate.
SELECT pg_temp.event('Canonical name', '2027-03-05 18:00+08', '{design}');
SELECT public.event_alert_merge_event((SELECT id FROM public.events WHERE name = 'Later AI'), (SELECT id FROM public.events WHERE name = 'Canonical name'));
DELETE FROM public.events WHERE name = 'Later AI';
SELECT is(pg_temp.names(pg_temp.matches('dee@example.com', '2027-01-25 09:00+08')), '{}', 'an event merged into another is not announced again under its new name');
SELECT is((SELECT count(*) FROM public.event_tags WHERE event_id = (SELECT id FROM public.events WHERE name = 'Canonical name')), 2::bigint, 'and its topics carry over');

-- Eight at most, the rest the week after.
SELECT pg_temp.event('Talk ' || n, '2027-02-01 10:00+08'::timestamptz + n * interval '1 day', '{ai}') FROM generate_series(1, 9) n;
SELECT is(jsonb_array_length(pg_temp.matches('dee@example.com', '2027-01-25 09:00+08')), 8, 'eight events at most');

-- ---- changing topics ----
SELECT is(public.event_alert_set_topics((SELECT manage_token FROM d), '{}') ->> 'state', 'no_topics', 'no topics is not a way to leave');
CREATE TEMP TABLE m AS SELECT public.event_alert_set_topics((SELECT manage_token FROM d), ARRAY[pg_temp.tag('design')]) AS r;
SELECT is((SELECT r ->> 'state' FROM m), 'saved', 'topics are saved');
SELECT is(public.event_alert_link((SELECT manage_token FROM d), 'manage') ->> 'state', 'used', 'the link is spent');
SELECT is(public.event_alert_set_topics((SELECT r ->> 'next_token' FROM m), ARRAY[pg_temp.tag('ai')]) ->> 'state', 'saved', 'the open page can save again');

-- ---- leaving ----
SELECT public.event_alert_claim_digests(10, '2027-01-25 09:00+08');
SELECT public.event_alert_finish_digest((SELECT id FROM public.event_alert_digests WHERE week_start = '2027-01-25'), 'uncertain', p_wait => '0');
SELECT is(public.event_alert_unsubscribe((SELECT unsubscribe_token FROM d)) ->> 'state', 'unsubscribed', 'unsubscribing');
SELECT is((SELECT count(*) FROM public.event_alert_claim_digests(10, '2027-01-25 09:05+08')), 0::bigint, 'takes effect at once, even for an email waiting to be retried');
SELECT is(public.event_alert_unsubscribe((SELECT unsubscribe_token FROM d)) ->> 'state', 'unsubscribed', 'twice is fine');
SELECT pg_temp.join_list('dee@example.com', '{ai}');
SELECT public.event_alert_unsubscribe((SELECT unsubscribe_token FROM d));
SELECT is(pg_temp.status('dee@example.com'), 'unsubscribed', 'an old email''s unsubscribe link still works after signing up again');

-- ---- bounces and complaints ----
SELECT pg_temp.join_list('eli@example.com', '{ai}');
SELECT public.event_alert_provider_report('complaint', (SELECT id FROM public.event_alert_tokens WHERE subscription_id = pg_temp.sub('eli@example.com')));
SELECT is(pg_temp.status('eli@example.com'), 'suppressed', 'a complaint stops everything');
SELECT is(pg_temp.signup('eli@example.com', '{ai}'), 'ok', 'signing up again looks the same from outside');
SELECT is((SELECT count(*) FROM public.event_alert_tokens WHERE subscription_id = pg_temp.sub('eli@example.com')), 1::bigint, 'but sends nothing');

-- ---- who can reach it ----
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.event_alert_subscriptions$$, '42501', NULL, 'a visitor cannot read subscribers');
SELECT throws_ok($$SELECT public.event_alert_subscribe('x@example.com', '{1}', 'ip', 'v')$$, '42501', NULL, 'nor sign anyone up past the site');
SELECT throws_ok($$SELECT * FROM public.event_alert_claim_digests(10)$$, '42501', NULL, 'nor claim an email');
SELECT throws_ok($$SELECT public.event_alert_metrics()$$, '42501', NULL, 'nor read the numbers');
SELECT throws_ok($$SELECT public.event_alert_token_value(gen_random_uuid())$$, '42501', NULL, 'nor make a link');
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
