-- ============================================================================
-- Two more choices for the weekly email: last-minute events, and all tech events
-- ============================================================================
--
-- Both stay off until event_alert_settings.mode is changed, like the weekly email.
--
-- All tech events (all_events): events on every topic instead of only some.
--
-- An event no person has given a topic is never emailed unless a person approves it
-- (event_alert_approved_events, a tick box on the admin's weekly email page). A topic
-- the import guessed is not a topic a person gave.
--
-- Every approval is for the title the event had, and giving an event its topics counts
-- as one. When the title changes, the event waits for a new approval, whether it has
-- topics or not. All of this holds for both emails.
--
-- Last-minute email (last_minute): only for people who tick the box. Tuesday to Sunday at 9:00 AM Manila time
-- (Monday has the weekly email), one email with the events that start in the next
-- three days and that this subscriber was never sent. Two a week at most.
--
-- It reuses the weekly email's tables, links, retries and unsubscribe. Functions
-- below that existed before are the same apart from what this needs; the ones
-- with a new parameter are dropped first, or both versions would exist.
-- ============================================================================

ALTER TABLE public.event_alert_settings
    -- Shares the email provider's daily quota (100 on Resend's free plan) with confirmations_per_day (50).
    ADD COLUMN last_minute_per_day   int      NOT NULL DEFAULT 40 CHECK (last_minute_per_day >= 0),
    -- True: an approved event with no topic goes to everyone who wants last-minute
    -- emails, marked "No topic yet". False: only to those who picked all tech events.
    ADD COLUMN last_minute_untagged  boolean  NOT NULL DEFAULT true;
ALTER TABLE public.event_alert_subscriptions
    ADD COLUMN last_minute boolean NOT NULL DEFAULT false,
    ADD COLUMN all_events  boolean NOT NULL DEFAULT false;
ALTER TABLE public.event_alert_tokens
    ADD COLUMN last_minute boolean NOT NULL DEFAULT false,
    ADD COLUMN all_events  boolean NOT NULL DEFAULT false,
    DROP CONSTRAINT event_alert_tokens_check1,
    ADD CONSTRAINT event_alert_tokens_agrees_to CHECK (
        purpose <> 'confirm' OR ((all_events OR cardinality(tag_ids) > 0) AND tag_ids IS NOT NULL AND consent_version IS NOT NULL));

ALTER TABLE public.event_alert_digests
    ADD COLUMN kind text NOT NULL DEFAULT 'weekly' CHECK (kind IN ('weekly', 'last_minute')),
    DROP CONSTRAINT event_alert_digests_subscription_id_week_start_key,
    ADD CONSTRAINT event_alert_digests_once_key UNIQUE (subscription_id, kind, week_start);
COMMENT ON TABLE public.event_alert_digests IS
    'One row per subscriber per week, or per day for kind last_minute. The unique key is what makes a repeated run harmless.';
COMMENT ON COLUMN public.event_alert_digests.week_start IS 'Weekly: the Monday. Last minute: the day itself.';

CREATE TABLE public.event_alert_approved_events (
    event_id       bigint       PRIMARY KEY REFERENCES public.events (id) ON DELETE CASCADE,
    -- As the person saw it. The approval holds only while the event still has this title.
    title          text         NOT NULL,
    -- True: also while it has no topic. False: only with the topics a person gave it.
    without_topic  boolean      NOT NULL DEFAULT false,
    approved_at    timestamptz  NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.event_alert_approved_events IS
    'Events a person said may be emailed, with the title they saw. Without a row here, an event is never emailed.';
ALTER TABLE public.event_alert_approved_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_alert_approved_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.event_alert_approved_events TO service_role;

/* A title as people see it: spaces around it, double spaces and line breaks don't count. */
CREATE FUNCTION public.event_alert_visible_title(p_title text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT btrim(regexp_replace(normalize(p_title), '[[:space:]\u00a0]+', ' ', 'g'))
$$;

/* Whether a person gave it a topic. One the import guessed doesn't count. */
CREATE FUNCTION public.event_alert_has_topic(p_event_id bigint)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.event_tags et JOIN public.tags t ON t.id = et.tag_id
        WHERE et.event_id = p_event_id AND et.source = 'manual' AND t.kind = 'topic' AND t.is_canonical)
$$;

/* Whether an event may be emailed as p_title: it is the title it has now, and the one approved. */
CREATE FUNCTION public.event_alert_is_approved(p_event_id bigint, p_title text)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.event_alert_approved_events a JOIN public.events e ON e.id = a.event_id
        WHERE a.event_id = p_event_id
          AND public.event_alert_visible_title(a.title) = public.event_alert_visible_title(e.name)
          AND public.event_alert_visible_title(p_title) = public.event_alert_visible_title(e.name)
          AND (a.without_topic OR public.event_alert_has_topic(e.id)))
$$;

/* For the admin, which reads it like a column of the table. */
CREATE FUNCTION public.title_changed(p_approval public.event_alert_approved_events)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT public.event_alert_visible_title(p_approval.title) <> public.event_alert_visible_title(e.name)
    FROM public.events e WHERE e.id = p_approval.event_id
$$;

-- Events that got their topics before titles were recorded: the title they have now counts as approved.
INSERT INTO public.event_alert_approved_events (event_id, title)
SELECT e.id, e.name FROM public.events e WHERE public.event_alert_has_topic(e.id);

/*
 * As before, and the approval comes along only when the kept event has the very title that was
 * approved. One given without a topic stays behind.
 */
CREATE OR REPLACE FUNCTION public.event_alert_merge_event(p_from bigint, p_into bigint)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
    INSERT INTO public.event_alert_delivered_events (subscription_id, event_id, digest_id)
    SELECT subscription_id, p_into, digest_id FROM public.event_alert_delivered_events WHERE event_id = p_from
    ON CONFLICT DO NOTHING;
    INSERT INTO public.event_tags (event_id, tag_id, source, confidence)
    SELECT p_into, tag_id, source, confidence FROM public.event_tags WHERE event_id = p_from
    ON CONFLICT (event_id, tag_id) DO UPDATE SET source = 'manual' WHERE EXCLUDED.source = 'manual';
    INSERT INTO public.event_alert_approved_events AS kept (event_id, title)
    SELECT e.id, a.title FROM public.event_alert_approved_events a JOIN public.events e ON e.id = p_into
    WHERE a.event_id = p_from AND NOT a.without_topic
      AND public.event_alert_visible_title(a.title) = public.event_alert_visible_title(e.name)
    ON CONFLICT (event_id) DO UPDATE SET title = EXCLUDED.title, without_topic = false, approved_at = now()
    WHERE public.event_alert_visible_title(kept.title) <> public.event_alert_visible_title(EXCLUDED.title);
$$;

DROP FUNCTION public.event_alert_subscribe(text, bigint[], text, text);
DROP FUNCTION public.event_alert_set_topics(text, bigint[]);
DROP FUNCTION public.event_alert_matches(uuid, bigint[], timestamptz);
DROP FUNCTION public.event_alert_claim_digests(int, timestamptz);
DROP FUNCTION public.event_alert_claim_confirmations(int);


-- ----------------------------------------------------------------------------
-- 1. Asking for it, and turning it off
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.event_alert_subscribe(p_email text, p_tag_ids bigint[], p_ip text, p_consent_version text,
                                             p_last_minute boolean DEFAULT false, p_all_events boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    s public.event_alert_settings;
    sub public.event_alert_subscriptions;
    address text := lower(btrim(p_email));
    topics bigint[];
    attempt bigint;
    token_id uuid := gen_random_uuid();
BEGIN
    SELECT * INTO s FROM public.event_alert_settings;
    IF s.mode = 'off' THEN RETURN 'closed'; END IF;

    SELECT array_agg(t.id ORDER BY t.id) INTO topics
    FROM public.tags t WHERE t.id = ANY (p_tag_ids) AND t.kind = 'topic' AND t.is_canonical;
    -- All events covers every topic, so the two are never kept together.
    IF p_all_events THEN topics := '{}'; END IF;
    IF topics IS NULL OR address IS NULL OR length(address) > 254
       OR address !~ '^[^[:space:]@<>,;"]+@[^[:space:]@<>,;"]+\.[^[:space:]@<>,;".]+$'
       OR coalesce(p_consent_version, '') = '' THEN
        RETURN 'invalid';
    END IF;

    -- One sign-up at a time, so requests sent together can't slip past the limits.
    PERFORM pg_advisory_xact_lock(hashtext('event_alert_subscribe'));

    attempt := public.event_alert_count_signup(p_ip);
    IF attempt IS NULL THEN RETURN 'slow_down'; END IF;

    IF (SELECT count(*) FROM public.event_alert_tokens t
        WHERE t.purpose = 'confirm' AND t.created_at > now() - interval '24 hours') >= s.confirmations_per_day THEN
        RETURN 'busy';
    END IF;

    IF s.mode = 'test' AND NOT EXISTS (SELECT 1 FROM unnest(s.test_recipients) r WHERE lower(btrim(r)) = address) THEN
        RETURN 'ok';
    END IF;

    INSERT INTO public.event_alert_subscriptions (email) VALUES (address) ON CONFLICT (email) DO NOTHING;
    SELECT * INTO sub FROM public.event_alert_subscriptions WHERE email = address FOR UPDATE;
    IF NOT public.event_alert_may_confirm(sub) THEN RETURN 'ok'; END IF;

    INSERT INTO public.event_alert_tokens
        (id, subscription_id, purpose, token_hash, tag_ids, consent_version, last_minute, all_events, expires_at, send_status)
    VALUES (token_id, sub.id, 'confirm', public.event_alert_token_hash(public.event_alert_token_value(token_id)),
            topics, p_consent_version, coalesce(p_last_minute, false), coalesce(p_all_events, false), now() + interval '48 hours', 'queued');
    UPDATE public.event_alert_signup_attempts SET confirm_id = token_id WHERE id = attempt;
    RETURN 'ok';
END $$;

CREATE OR REPLACE FUNCTION public.event_alert_link(p_token text, p_purpose text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT coalesce((
        SELECT jsonb_build_object(
            'state', CASE
                WHEN t.expires_at <= now() THEN 'expired'
                WHEN sub.status = 'suppressed' THEN 'expired'
                WHEN t.purpose <> 'confirm' AND sub.status = 'unsubscribed' THEN 'unsubscribed'
                WHEN t.used_at IS NOT NULL AND t.purpose <> 'unsubscribe' THEN 'used'
                ELSE 'ready' END,
            -- Enough to recognise your own address, and not to read someone else's.
            'email', left(sub.email, 1) || '•••@' || split_part(sub.email, '@', 2),
            'last_minute', CASE WHEN t.purpose = 'confirm' THEN t.last_minute ELSE sub.last_minute END,
            'all_events', CASE WHEN t.purpose = 'confirm' THEN t.all_events ELSE sub.all_events END,
            'topics', to_jsonb(CASE WHEN t.purpose = 'confirm' THEN t.tag_ids ELSE ARRAY(
                SELECT st.tag_id FROM public.event_alert_subscription_tags st
                WHERE st.subscription_id = sub.id ORDER BY st.tag_id) END))
        FROM public.event_alert_tokens t
        JOIN public.event_alert_subscriptions sub ON sub.id = t.subscription_id
        WHERE t.token_hash = public.event_alert_token_hash(p_token) AND t.purpose = p_purpose
    ), '{"state":"unknown"}')
$$;

CREATE OR REPLACE FUNCTION public.event_alert_confirm(p_token text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    t public.event_alert_tokens;
    sub public.event_alert_subscriptions;
    link jsonb;
BEGIN
    -- The subscription is locked first everywhere, so two links can't deadlock.
    SELECT s.* INTO sub FROM public.event_alert_subscriptions s
    WHERE s.id = (SELECT k.subscription_id FROM public.event_alert_tokens k
                  WHERE k.token_hash = public.event_alert_token_hash(p_token) AND k.purpose = 'confirm')
    FOR UPDATE;
    link := public.event_alert_link(p_token, 'confirm');
    IF link ->> 'state' <> 'ready' THEN RETURN link; END IF;
    SELECT * INTO t FROM public.event_alert_tokens k WHERE k.token_hash = public.event_alert_token_hash(p_token);

    UPDATE public.event_alert_subscriptions
    SET status = 'active',
        confirmed_at = CASE WHEN status = 'active' THEN confirmed_at ELSE now() END,
        consent_version = t.consent_version, last_minute = t.last_minute, all_events = t.all_events, unsubscribed_at = NULL
    WHERE id = sub.id;
    DELETE FROM public.event_alert_subscription_tags WHERE subscription_id = sub.id;
    INSERT INTO public.event_alert_subscription_tags (subscription_id, tag_id)
    SELECT sub.id, g.id FROM public.tags g WHERE g.id = ANY (t.tag_ids) AND g.kind = 'topic' AND g.is_canonical;
    -- This link, and any older one still waiting.
    UPDATE public.event_alert_tokens SET used_at = now()
    WHERE subscription_id = sub.id AND purpose = 'confirm' AND used_at IS NULL AND created_at <= t.created_at;
    RETURN link || '{"state":"confirmed"}';
END $$;

/* As before, and p_last_minute turns the last-minute email on or off. Null leaves it. */
CREATE FUNCTION public.event_alert_set_topics(p_token text, p_tag_ids bigint[], p_last_minute boolean DEFAULT NULL,
                                              p_all_events boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    t public.event_alert_tokens;
    link jsonb;
    topics bigint[];
    wants boolean;
BEGIN
    PERFORM 1 FROM public.event_alert_subscriptions s
    WHERE s.id = (SELECT k.subscription_id FROM public.event_alert_tokens k
                  WHERE k.token_hash = public.event_alert_token_hash(p_token) AND k.purpose = 'manage')
    FOR UPDATE;
    link := public.event_alert_link(p_token, 'manage');
    IF link ->> 'state' <> 'ready' THEN RETURN link; END IF;
    SELECT array_agg(g.id ORDER BY g.id) INTO topics
    FROM public.tags g WHERE g.id = ANY (p_tag_ids) AND g.kind = 'topic' AND g.is_canonical;
    IF p_all_events THEN topics := '{}'; END IF;
    IF topics IS NULL THEN RETURN link || '{"state":"no_topics"}'; END IF;

    UPDATE public.event_alert_tokens SET used_at = now()
    WHERE token_hash = public.event_alert_token_hash(p_token) RETURNING * INTO t;
    UPDATE public.event_alert_subscriptions SET last_minute = coalesce(p_last_minute, last_minute), all_events = coalesce(p_all_events, false)
    WHERE id = t.subscription_id RETURNING last_minute INTO wants;
    DELETE FROM public.event_alert_subscription_tags WHERE subscription_id = t.subscription_id;
    INSERT INTO public.event_alert_subscription_tags (subscription_id, tag_id) SELECT t.subscription_id, unnest(topics);
    RETURN link || jsonb_build_object('state', 'saved', 'topics', to_jsonb(topics), 'last_minute', wants, 'all_events', coalesce(p_all_events, false), 'next_token',
        public.event_alert_new_token(t.subscription_id, 'manage', NULL, interval '1 hour'));
END $$;


-- ----------------------------------------------------------------------------
-- 2. Which events, and when
-- ----------------------------------------------------------------------------

/*
 * The rules in 20261224040000_event_alerts.sql, plus:
 *   * p_before: only events that start before then.
 *   * p_all: events on any topic, and approved events with none.
 *   * p_untagged: also approved events with no topic.
 *   * A person approved the title it has now, always.
 *   * Not an event in an email that may have gone out, so one without a clear
 *     answer isn't repeated in the next day's email.
 */
CREATE FUNCTION public.event_alert_matches(p_subscription_id uuid, p_tag_ids bigint[], p_now timestamptz DEFAULT now(),
                                           p_before timestamptz DEFAULT 'infinity', p_untagged boolean DEFAULT false,
                                           p_all boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    WITH matched AS (
        SELECT DISTINCT ON (lower(btrim(e.name)), (e.start_time AT TIME ZONE 'Asia/Manila')::date)
               e.id, e.name, e.slug, e.start_time, e.end_time, e.format, e.location, e.venue_id,
               link.source, link.url
        FROM public.events e
        CROSS JOIN LATERAL (
            SELECT l.source, l.url FROM public.event_source_links l
            WHERE l.event_id = e.id AND l.url ~* '^https?://'
            ORDER BY (l.id = e.primary_source_link_id) DESC NULLS LAST, l.id
            LIMIT 1
        ) link
        CROSS JOIN LATERAL (
            SELECT count(*) AS topics, count(*) FILTER (WHERE et.tag_id = ANY (p_tag_ids)) AS wanted
            FROM public.event_tags et JOIN public.tags t ON t.id = et.tag_id
            WHERE et.event_id = e.id AND et.source = 'manual' AND t.kind = 'topic' AND t.is_canonical
        ) given
        WHERE e.status = 'published'
          AND e.start_time > p_now AND e.start_time < p_before
          AND CASE WHEN given.topics > 0 THEN p_all OR given.wanted > 0 ELSE p_all OR p_untagged END
          AND public.event_alert_is_approved(e.id, e.name)
          AND NOT EXISTS (
              SELECT 1 FROM (
                  SELECT d.event_id FROM public.event_alert_delivered_events d WHERE d.subscription_id = p_subscription_id
                  UNION ALL
                  SELECT (item ->> 'id')::bigint FROM public.event_alert_digests u
                  CROSS JOIN LATERAL jsonb_array_elements(u.events) item
                  WHERE u.subscription_id = p_subscription_id AND (u.maybe_sent OR u.status IN ('sending', 'uncertain'))
              ) had JOIN public.events seen ON seen.id = had.event_id
              WHERE seen.id = e.id OR (
                  lower(btrim(seen.name)) = lower(btrim(e.name))
                  AND (seen.start_time AT TIME ZONE 'Asia/Manila')::date = (e.start_time AT TIME ZONE 'Asia/Manila')::date))
        ORDER BY lower(btrim(e.name)), (e.start_time AT TIME ZONE 'Asia/Manila')::date, e.id
    ), picked AS (
        SELECT * FROM matched ORDER BY start_time, id LIMIT 8
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'slug', p.slug, 'start_time', p.start_time, 'end_time', p.end_time,
        'format', p.format, 'source', p.source, 'source_url', p.url,
        'place', coalesce((SELECT v.name FROM public.venues v WHERE v.id = p.venue_id), nullif(btrim(p.location), '')),
        'hosts', (SELECT coalesce(jsonb_agg(h.name ORDER BY h.position), '[]') FROM (
            SELECT coalesce(o.name, a.name) AS name, min(eo.position) AS position
            FROM public.event_organizers eo
            JOIN public.accounts a ON a.account_id = eo.account_id
            LEFT JOIN public.organizations o ON o.id = a.organization_id
            WHERE eo.event_id = p.id GROUP BY 1) h),
        'topics', (SELECT coalesce(jsonb_agg(t.name ORDER BY t.name), '[]') FROM public.event_tags et JOIN public.tags t ON t.id = et.tag_id
                   WHERE et.event_id = p.id AND (p_all OR et.tag_id = ANY (p_tag_ids)) AND et.source = 'manual'
                     AND t.kind = 'topic' AND t.is_canonical)
    ) ORDER BY p.start_time, p.id), '[]')
    FROM picked p
$$;

/* Open for three hours, enough for retries while the email still comes in the morning. */
CREATE FUNCTION public.event_alert_last_minute_day(p_now timestamptz DEFAULT now())
RETURNS TABLE (week_start date, opens_at timestamptz, closes_at timestamptz)
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT d.day::date, o.at,
           -- Monday never opens: that is the weekly email's day.
           CASE WHEN extract(isodow FROM d.day) = 1 THEN o.at ELSE o.at + interval '3 hours' END
    FROM (SELECT date_trunc('day', p_now AT TIME ZONE 'Asia/Manila') AS day) d
    CROSS JOIN LATERAL (SELECT (d.day + interval '9 hours') AT TIME ZONE 'Asia/Manila' AS at) o
$$;


-- ----------------------------------------------------------------------------
-- 3. Sending
-- ----------------------------------------------------------------------------

/* As before, for either kind of email. */
CREATE FUNCTION public.event_alert_claim_digests(p_limit int, p_now timestamptz DEFAULT now(),
                                                 p_kind text DEFAULT 'weekly')
RETURNS TABLE (digest_id uuid, email text, week_start date, events jsonb, manage_token text, unsubscribe_token text)
LANGUAGE plpgsql SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
    s public.event_alert_settings;
    w record;
    rec record;
    found jsonb;
    given int := 0;
    room int := 2147483647;
    late boolean := p_kind = 'last_minute';
    -- Weekly: anything ahead. Last minute: from two hours ahead to three days.
    from_time timestamptz := CASE WHEN p_kind = 'last_minute' THEN p_now + interval '2 hours' ELSE p_now END;
    to_time timestamptz := CASE WHEN p_kind = 'last_minute' THEN p_now + interval '3 days' ELSE 'infinity' END;
BEGIN
    IF p_kind NOT IN ('weekly', 'last_minute') THEN RAISE EXCEPTION 'unknown kind %', p_kind; END IF;
    SELECT * INTO s FROM public.event_alert_settings;
    IF late THEN
        SELECT * INTO w FROM public.event_alert_last_minute_day(p_now);
        -- One run at a time, so runs together can't slip past the day's limit.
        PERFORM pg_advisory_xact_lock(hashtext('event_alert_last_minute'));
    ELSE
        SELECT * INTO w FROM public.event_alert_week(p_now);
    END IF;
    IF s.mode = 'off' OR (s.mode = 'live' AND (p_now < w.opens_at OR p_now >= w.closes_at)) THEN RETURN; END IF;

    FOR rec IN
        SELECT d.id, d.subscription_id, d.status, d.maybe_sent, d.events, sub.email, sub.all_events
        FROM public.event_alert_digests d
        JOIN public.event_alert_subscriptions sub ON sub.id = d.subscription_id AND sub.status = 'active'
        WHERE d.kind = p_kind AND d.week_start = w.week_start AND d.attempts < 6
          AND (NOT late OR sub.last_minute)
          AND ((d.status IN ('retry', 'uncertain') AND d.next_attempt_at <= p_now)
               OR (d.status = 'sending' AND d.claimed_at < p_now - interval '10 minutes'))
          AND (s.mode = 'live' OR EXISTS (SELECT 1 FROM unnest(s.test_recipients) r WHERE lower(btrim(r)) = sub.email))
        ORDER BY d.created_at
        LIMIT p_limit
        FOR UPDATE OF d, sub SKIP LOCKED
    LOOP
        found := rec.events;
        -- A claim that never reported back may have been sent.
        IF NOT rec.maybe_sent AND rec.status = 'retry' THEN
            found := public.event_alert_matches(rec.subscription_id, ARRAY(
                SELECT st.tag_id FROM public.event_alert_subscription_tags st
                WHERE st.subscription_id = rec.subscription_id), from_time, to_time, late AND s.last_minute_untagged, rec.all_events);
        END IF;
        UPDATE public.event_alert_digests d
        SET status = CASE WHEN found = '[]' THEN 'skipped' ELSE 'sending' END, events = found,
            attempts = d.attempts + 1, claimed_at = p_now, maybe_sent = rec.maybe_sent OR rec.status <> 'retry'
        WHERE d.id = rec.id;
        CONTINUE WHEN found = '[]';
        given := given + 1;
        digest_id := rec.id; email := rec.email; week_start := w.week_start; events := found;
        SELECT max(public.event_alert_token_value(t.id)) FILTER (WHERE t.purpose = 'manage'),
               max(public.event_alert_token_value(t.id)) FILTER (WHERE t.purpose = 'unsubscribe')
        INTO manage_token, unsubscribe_token
        FROM public.event_alert_tokens t WHERE t.digest_id = rec.id;
        RETURN NEXT;
    END LOOP;

    IF late THEN
        SELECT s.last_minute_per_day - count(*) INTO room FROM public.event_alert_digests d
        WHERE d.kind = 'last_minute' AND d.week_start = w.week_start AND d.status NOT IN ('skipped', 'cancelled');
    END IF;

    FOR rec IN
        SELECT sub.id, sub.email, sub.all_events
        FROM public.event_alert_subscriptions sub
        WHERE sub.status = 'active'
          AND (s.mode = 'test' OR sub.confirmed_at < w.opens_at)
          AND (s.mode = 'live' OR EXISTS (SELECT 1 FROM unnest(s.test_recipients) r WHERE lower(btrim(r)) = sub.email))
          AND NOT EXISTS (SELECT 1 FROM public.event_alert_digests d
                          WHERE d.subscription_id = sub.id AND d.kind = p_kind AND d.week_start = w.week_start)
          -- Two last-minute emails a week at most, Monday to Sunday.
          AND (NOT late OR (sub.last_minute AND (
              SELECT count(*) FROM public.event_alert_digests d
              WHERE d.subscription_id = sub.id AND d.kind = 'last_minute' AND d.week_start >= date_trunc('week', w.week_start)::date
                AND d.status NOT IN ('skipped', 'cancelled')) < 2))
        -- When the day's limit is short, whoever has waited longest goes first.
        ORDER BY CASE WHEN late THEN (SELECT max(d.week_start) FROM public.event_alert_digests d
                                      WHERE d.subscription_id = sub.id AND d.kind = 'last_minute' AND d.status = 'sent') END NULLS FIRST,
                 sub.confirmed_at, sub.id
        FOR UPDATE OF sub SKIP LOCKED
    LOOP
        EXIT WHEN given >= p_limit OR room <= 0;
        found := public.event_alert_matches(rec.id, ARRAY(
            SELECT st.tag_id FROM public.event_alert_subscription_tags st WHERE st.subscription_id = rec.id),
            from_time, to_time, late AND s.last_minute_untagged, rec.all_events);
        INSERT INTO public.event_alert_digests (subscription_id, kind, week_start, status, events, attempts, claimed_at)
        VALUES (rec.id, p_kind, w.week_start, CASE WHEN found = '[]' THEN 'skipped' ELSE 'sending' END, found,
                CASE WHEN found = '[]' THEN 0 ELSE 1 END, p_now)
        ON CONFLICT (subscription_id, kind, week_start) DO NOTHING
        RETURNING id INTO digest_id;
        CONTINUE WHEN digest_id IS NULL OR found = '[]';
        given := given + 1; room := room - 1;
        email := rec.email; week_start := w.week_start; events := found;
        manage_token := public.event_alert_new_token(rec.id, 'manage', digest_id, interval '90 days');
        unsubscribe_token := public.event_alert_new_token(rec.id, 'unsubscribe', digest_id, interval '1 year');
        RETURN NEXT;
    END LOOP;
END $$;

/*
 * Asked right before each digest is sent, because minutes can pass after it was claimed.
 * False when it holds an event whose title is no longer approved. Then it
 * goes back to be picked again without that event. If an earlier try may have gone out,
 * its content can't change any more, so it is given up instead.
 */
CREATE FUNCTION public.event_alert_may_send(p_digest_id uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    d public.event_alert_digests;
BEGIN
    SELECT * INTO d FROM public.event_alert_digests WHERE id = p_digest_id AND status = 'sending' FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(d.events) item
        WHERE NOT public.event_alert_is_approved((item ->> 'id')::bigint, item ->> 'name')
    ) THEN RETURN true; END IF;

    UPDATE public.event_alert_digests
    SET status = CASE WHEN d.maybe_sent THEN 'failed' ELSE 'retry' END,
        attempts = d.attempts - CASE WHEN d.maybe_sent THEN 0 ELSE 1 END,
        next_attempt_at = now(), last_error = 'An event in it needs approval again'
    WHERE id = d.id;
    RETURN false;
END $$;

CREATE FUNCTION public.event_alert_claim_confirmations(p_limit int)
RETURNS TABLE (token_id uuid, email text, topics text[], token text, last_minute boolean, all_events boolean)
LANGUAGE plpgsql SET search_path = '' AS $$
#variable_conflict use_column
BEGIN
    IF (SELECT s.mode FROM public.event_alert_settings s) = 'off' THEN RETURN; END IF;
    RETURN QUERY
    WITH next AS (
        SELECT t.id FROM public.event_alert_tokens t
        JOIN public.event_alert_subscriptions sub ON sub.id = t.subscription_id AND sub.status <> 'suppressed'
        CROSS JOIN public.event_alert_settings s
        WHERE t.used_at IS NULL AND t.expires_at > now() AND t.attempts < 5
          AND ((t.send_status = 'queued' AND coalesce(t.next_attempt_at, now()) <= now())
               OR (t.send_status = 'sending' AND t.claimed_at < now() - interval '10 minutes'))
          AND (s.mode = 'live' OR EXISTS (SELECT 1 FROM unnest(s.test_recipients) r WHERE lower(btrim(r)) = sub.email))
        ORDER BY t.created_at LIMIT p_limit
        FOR UPDATE OF t SKIP LOCKED
    ), claimed AS (
        UPDATE public.event_alert_tokens t
        SET send_status = 'sending', attempts = t.attempts + 1, claimed_at = now()
        FROM next WHERE t.id = next.id
        RETURNING t.id, t.subscription_id, t.tag_ids, t.last_minute, t.all_events
    )
    SELECT c.id, sub.email,
           ARRAY(SELECT g.name FROM public.tags g WHERE g.id = ANY (c.tag_ids) ORDER BY g.name),
           public.event_alert_token_value(c.id), c.last_minute, c.all_events
    FROM claimed c JOIN public.event_alert_subscriptions sub ON sub.id = c.subscription_id;
END $$;


-- ----------------------------------------------------------------------------
-- 4. Admin numbers, cleaning up, schedule
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.event_alert_metrics()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    WITH counts AS (
        SELECT count(*) FILTER (WHERE status = 'active') AS active,
               count(*) FILTER (WHERE status = 'pending') AS pending,
               count(*) FILTER (WHERE status = 'suppressed') AS suppressed,
               count(*) FILTER (WHERE confirmed_at > now() - interval '30 days') AS confirmed_30d,
               count(*) FILTER (WHERE unsubscribed_at > now() - interval '30 days') AS unsubscribed_30d
        FROM public.event_alert_subscriptions
    ), would AS (
        SELECT jsonb_array_length(public.event_alert_matches(sub.id, ARRAY(
            SELECT st.tag_id FROM public.event_alert_subscription_tags st WHERE st.subscription_id = sub.id),
            p_all => sub.all_events)) AS n
        FROM public.event_alert_subscriptions sub WHERE sub.status = 'active'
    ), late AS (
        SELECT jsonb_array_length(public.event_alert_matches(sub.id, ARRAY(
            SELECT st.tag_id FROM public.event_alert_subscription_tags st WHERE st.subscription_id = sub.id),
            now() + interval '2 hours', now() + interval '3 days',
            (SELECT last_minute_untagged FROM public.event_alert_settings), sub.all_events)) AS n
        FROM public.event_alert_subscriptions sub WHERE sub.status = 'active' AND sub.last_minute
    )
    SELECT jsonb_build_object(
        'mode', (SELECT mode FROM public.event_alert_settings),
        'active', c.active, 'pending', c.pending, 'suppressed', c.suppressed,
        'confirmed_30d', c.confirmed_30d, 'unsubscribed_30d', c.unsubscribed_30d,
        'unsubscribe_rate_30d', round(100.0 * c.unsubscribed_30d / nullif(c.active + c.unsubscribed_30d, 0), 1),
        'confirmations_failed', (SELECT count(*) FROM public.event_alert_tokens WHERE send_status = 'failed'),
        'next_digest', (SELECT jsonb_build_object('emails', count(*) FILTER (WHERE n > 0),
                                                  'nothing_new', count(*) FILTER (WHERE n = 0)) FROM would),
        'all_events', (SELECT count(*) FROM public.event_alert_subscriptions WHERE status = 'active' AND all_events),
        -- Upcoming events a person meant to have emailed, held back by their title.
        'waiting', (SELECT jsonb_build_object('title_changed', count(*) FILTER (WHERE a.event_id IS NOT NULL),
                                              'never_approved', count(*) FILTER (WHERE a.event_id IS NULL))
                    FROM public.events e LEFT JOIN public.event_alert_approved_events a ON a.event_id = e.id
                    WHERE e.status = 'published' AND e.start_time > now()
                      AND (a.without_topic OR public.event_alert_has_topic(e.id))
                      AND NOT public.event_alert_is_approved(e.id, e.name)),
        'last_minute', jsonb_build_object(
            'subscribers', (SELECT count(*) FROM late), 'emails_now', (SELECT count(*) FROM late WHERE n > 0),
            'per_day', (SELECT last_minute_per_day FROM public.event_alert_settings),
            'untagged', (SELECT last_minute_untagged FROM public.event_alert_settings),
            'sent_7d', (SELECT count(*) FROM public.event_alert_digests WHERE kind = 'last_minute' AND status = 'sent' AND sent_at > now() - interval '7 days'),
            'failed_7d', (SELECT count(*) FROM public.event_alert_digests WHERE kind = 'last_minute' AND status = 'failed' AND created_at > now() - interval '7 days')),
        'topics', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'subscribers', (
                       SELECT count(*) FROM public.event_alert_subscription_tags st
                       JOIN public.event_alert_subscriptions sub ON sub.id = st.subscription_id AND sub.status = 'active'
                       WHERE st.tag_id = t.id)) ORDER BY t.name), '[]')
                   FROM public.tags t WHERE t.kind = 'topic' AND t.is_canonical),
        'weeks', (SELECT coalesce(jsonb_agg(w ORDER BY w.week_start DESC), '[]') FROM (
                      SELECT d.week_start,
                             count(*) FILTER (WHERE d.status = 'sent') AS sent,
                             count(*) FILTER (WHERE d.status = 'skipped') AS nothing_new,
                             count(*) FILTER (WHERE d.status = 'failed') AS failed,
                             count(*) FILTER (WHERE d.status IN ('sending', 'retry', 'uncertain')) AS unsettled,
                             max(d.last_error) FILTER (WHERE d.status <> 'sent') AS last_error
                      FROM public.event_alert_digests d WHERE d.kind = 'weekly' GROUP BY d.week_start ORDER BY d.week_start DESC LIMIT 4) w))
    FROM counts c
$$;

CREATE OR REPLACE FUNCTION private.clean_event_alerts()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.event_alert_digests d
    SET status = 'failed', last_error = coalesce(d.last_error, 'No answer before the week closed')
    WHERE d.status IN ('sending', 'retry', 'uncertain') AND d.created_at < now() - interval '24 hours';
    DELETE FROM public.event_alert_digests WHERE kind = 'last_minute' AND status = 'skipped' AND created_at < now() - interval '8 days';
    DELETE FROM public.event_alert_signup_attempts WHERE created_at < now() - interval '1 day';
    DELETE FROM public.event_alert_tokens WHERE expires_at < now() - interval '1 day';
    -- Never confirmed: gone within a week. Left: gone within 30 days.
    DELETE FROM public.event_alert_subscriptions WHERE status = 'pending' AND created_at < now() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM public.event_alert_tokens t WHERE t.subscription_id = event_alert_subscriptions.id);
    DELETE FROM public.event_alert_subscriptions WHERE status = 'unsubscribed' AND unsubscribed_at < now() - interval '29 days';
$$;

-- 01:00 UTC is 9:00 AM in Manila.
SELECT cron.schedule('send-last-minute-event-alerts', '*/5 1-3 * * 0,2-6', $$SELECT private.call_event_alerts('last_minute')$$);
