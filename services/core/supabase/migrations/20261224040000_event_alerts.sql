-- ============================================================================
-- Weekly email digest by topic (issue #91)
-- ============================================================================
--
-- A visitor gives an email address and topics, confirms by email, and gets one
-- email on Monday at 9:00 AM Manila time, only when there are new events.
--
-- Nothing is sent when this migration lands. event_alert_settings.mode starts
-- as 'off': the site shows no form and the cron jobs do nothing. 'test' accepts
-- and sends only to event_alert_settings.test_recipients. 'live' is for everyone.
--
-- Who does what:
--   * The site's /api/alerts/* routes call the public functions below as
--     service_role. They never see an email being sent or a confirmation token.
--   * The event-alerts Edge Function claims work, sends it, and reports back.
--   * The event-alerts-webhook Edge Function reports deliveries, bounces and
--     complaints.
--
-- Access: every table is closed to anon and authenticated. The public functions
-- are SECURITY INVOKER and touch those tables, so an API visitor who calls one
-- gets "permission denied for table". EXECUTE is not revoked: a denied function
-- call segfaults Supabase's Postgres 17.6 (see 20261103010000_scraper_status.sql).
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. Topics people can pick
-- ----------------------------------------------------------------------------

INSERT INTO public.tags (slug, name, kind, is_canonical, description) VALUES
    ('ai',          'AI & Machine Learning', 'topic', true, 'AI/ML focused — talks, workshops, tooling.'),
    ('javascript',  'JavaScript & Web',      'topic', true, 'JavaScript, TypeScript, and building for the web.'),
    ('open-source', 'Open Source',           'topic', true, 'Open source projects, contributing, and communities.')
ON CONFLICT (slug) DO UPDATE
    SET name = EXCLUDED.name, kind = EXCLUDED.kind, is_canonical = true;


-- ----------------------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------------------

CREATE TABLE public.event_alert_settings (
    id                     boolean     PRIMARY KEY DEFAULT true CHECK (id),
    mode                   text        NOT NULL DEFAULT 'off' CHECK (mode IN ('off', 'test', 'live')),
    test_recipients        text[]      NOT NULL DEFAULT '{}',
    -- A stop on confirmation emails, so a bot can't spend the provider's quota.
    confirmations_per_day  int         NOT NULL DEFAULT 50 CHECK (confirmations_per_day >= 0),
    functions_url          text        NOT NULL DEFAULT 'https://enwcrupzidbcwimyttla.supabase.co/functions/v1',
    -- Made here, so there is nothing to copy around. token_key signs the links in
    -- emails; function_key is what pg_cron shows the Edge Function.
    token_key              text        NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
    function_key           text        NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
    updated_at             timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.event_alert_settings DEFAULT VALUES;

COMMENT ON TABLE public.event_alert_settings IS
    'One row. mode: off (default) | test (only test_recipients) | live. Changing token_key breaks every link already emailed.';

CREATE TABLE public.event_alert_subscriptions (
    id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    email              text        NOT NULL UNIQUE
                                   CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
    status             text        NOT NULL DEFAULT 'pending'
                                   CHECK (status IN ('pending', 'active', 'unsubscribed', 'suppressed')),
    frequency          text        NOT NULL DEFAULT 'weekly' CHECK (frequency = 'weekly'),
    consent_version    text,
    confirmed_at       timestamptz,
    unsubscribed_at    timestamptz,
    suppressed_at      timestamptz,
    suppressed_reason  text        CHECK (suppressed_reason IN ('bounce', 'complaint')),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    CHECK (status <> 'active' OR (confirmed_at IS NOT NULL AND consent_version IS NOT NULL))
);
CREATE INDEX event_alert_subscriptions_status_idx ON public.event_alert_subscriptions (status);

COMMENT ON TABLE public.event_alert_subscriptions IS
    'Email addresses. Only active ones get the digest, and only a confirmation link makes one active.';

CREATE TABLE public.event_alert_subscription_tags (
    subscription_id  uuid    NOT NULL REFERENCES public.event_alert_subscriptions (id) ON DELETE CASCADE,
    tag_id           bigint  NOT NULL REFERENCES public.tags (id) ON DELETE CASCADE,
    PRIMARY KEY (subscription_id, tag_id)
);
CREATE INDEX event_alert_subscription_tags_tag_idx ON public.event_alert_subscription_tags (tag_id);

CREATE TABLE public.event_alert_digests (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id  uuid        NOT NULL REFERENCES public.event_alert_subscriptions (id) ON DELETE CASCADE,
    week_start       date        NOT NULL,
    -- sending: claimed. retry: refused for now, surely not sent. uncertain: no clear
    -- answer. skipped: nothing new that week. cancelled: unsubscribed first.
    status           text        NOT NULL
                                 CHECK (status IN ('sending', 'retry', 'uncertain', 'sent', 'skipped', 'failed', 'cancelled')),
    events           jsonb       NOT NULL DEFAULT '[]',
    attempts         int         NOT NULL DEFAULT 0,
    -- True once an attempt may have gone out. From then on the content can't change,
    -- because the provider matches a retry to the first try by key and content.
    maybe_sent       boolean     NOT NULL DEFAULT false,
    claimed_at       timestamptz,
    next_attempt_at  timestamptz,
    provider_id      text,
    last_error       text,
    sent_at          timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (subscription_id, week_start)
);
CREATE INDEX event_alert_digests_week_idx ON public.event_alert_digests (week_start, status);

COMMENT ON TABLE public.event_alert_digests IS
    'One row per subscriber per week. The unique key is what makes a repeated run harmless.';

CREATE TABLE public.event_alert_delivered_events (
    subscription_id  uuid        NOT NULL REFERENCES public.event_alert_subscriptions (id) ON DELETE CASCADE,
    event_id         bigint      NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
    digest_id        uuid        NOT NULL REFERENCES public.event_alert_digests (id) ON DELETE CASCADE,
    created_at       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (subscription_id, event_id)
);
CREATE INDEX event_alert_delivered_events_event_idx ON public.event_alert_delivered_events (event_id);
CREATE INDEX event_alert_delivered_events_digest_idx ON public.event_alert_delivered_events (digest_id);

-- A confirmation is a token waiting to be emailed, so its row is also the outbox.
CREATE TABLE public.event_alert_tokens (
    id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id  uuid        NOT NULL REFERENCES public.event_alert_subscriptions (id) ON DELETE CASCADE,
    digest_id        uuid        REFERENCES public.event_alert_digests (id) ON DELETE CASCADE,
    purpose          text        NOT NULL CHECK (purpose IN ('confirm', 'manage', 'unsubscribe')),
    token_hash       text        NOT NULL UNIQUE,
    -- What a confirmation agrees to. Kept on the token, so a second sign-up for the
    -- same address can't change what an earlier email's link turns on.
    tag_ids          bigint[],
    consent_version  text,
    expires_at       timestamptz NOT NULL,
    used_at          timestamptz,
    send_status      text        CHECK (send_status IN ('queued', 'sending', 'sent', 'failed')),
    attempts         int         NOT NULL DEFAULT 0,
    claimed_at       timestamptz,
    next_attempt_at  timestamptz,
    provider_id      text,
    last_error       text,
    created_at       timestamptz NOT NULL DEFAULT now(),
    CHECK ((purpose = 'confirm') = (send_status IS NOT NULL)),
    CHECK (purpose <> 'confirm' OR (cardinality(tag_ids) > 0 AND consent_version IS NOT NULL))
);
CREATE INDEX event_alert_tokens_subscription_idx ON public.event_alert_tokens (subscription_id, purpose, created_at);
CREATE INDEX event_alert_tokens_digest_idx ON public.event_alert_tokens (digest_id);
CREATE INDEX event_alert_tokens_outbox_idx ON public.event_alert_tokens (created_at)
    WHERE send_status IN ('queued', 'sending');

COMMENT ON COLUMN public.event_alert_tokens.token_hash IS
    'sha256 of the link''s token. The token itself is an HMAC of this row''s id, so a retry builds the same link without storing it.';

-- Kept for a day or two. Addresses are only kept scrambled.
CREATE TABLE public.event_alert_signup_attempts (
    id            bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ip_hash       text        NOT NULL,
    network_hash  text        NOT NULL,
    -- The confirmation it led to, if any.
    confirm_id    uuid        REFERENCES public.event_alert_tokens (id) ON DELETE SET NULL,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_alert_signup_attempts_idx ON public.event_alert_signup_attempts (ip_hash, created_at);
CREATE INDEX event_alert_signup_attempts_network_idx ON public.event_alert_signup_attempts (network_hash, created_at);
CREATE INDEX event_alert_signup_attempts_confirm_idx ON public.event_alert_signup_attempts (confirm_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['event_alert_settings', 'event_alert_subscriptions', 'event_alert_subscription_tags',
        'event_alert_digests', 'event_alert_delivered_events', 'event_alert_tokens', 'event_alert_signup_attempts']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
        EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['event_alert_settings', 'event_alert_subscriptions', 'event_alert_digests'] LOOP
        EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
            'set_' || t || '_updated_at', t);
    END LOOP;
END $$;


-- ----------------------------------------------------------------------------
-- 3. Links in emails
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.event_alert_token_value(p_id uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT encode(extensions.hmac(p_id::text, s.token_key, 'sha256'), 'hex') FROM public.event_alert_settings s
$$;

CREATE FUNCTION public.event_alert_token_hash(p_token text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    SELECT encode(extensions.digest(p_token, 'sha256'), 'hex')
$$;

/* Makes a manage or unsubscribe token, and returns what goes in the link. */
CREATE FUNCTION public.event_alert_new_token(p_subscription_id uuid, p_purpose text, p_digest_id uuid, p_lasts interval)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    new_id uuid := gen_random_uuid();
    value text := public.event_alert_token_value(new_id);
BEGIN
    INSERT INTO public.event_alert_tokens (id, subscription_id, digest_id, purpose, token_hash, expires_at)
    VALUES (new_id, p_subscription_id, p_digest_id, p_purpose, public.event_alert_token_hash(value), now() + p_lasts);
    RETURN value;
END $$;


-- ----------------------------------------------------------------------------
-- 4. Signing up, confirming, changing, leaving
-- ----------------------------------------------------------------------------

CREATE FUNCTION public.event_alert_signup_state()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT jsonb_build_object(
        'mode', s.mode,
        'topics', coalesce((
            SELECT jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) ORDER BY t.name)
            FROM public.tags t WHERE t.kind = 'topic' AND t.is_canonical
        ), '[]'))
    FROM public.event_alert_settings s
$$;

/*
 * Counts one sign-up, and returns its id, or null when there were too many:
 *   * 10 an hour from one visitor;
 *   * 5 a day from one visitor that nobody confirmed;
 *   * 10 a day from one network that nobody confirmed, and 20 in all.
 * Confirming gives a place back, so people who share a connection aren't held up by
 * each other, and the day's confirmations can't all go to one place. A sign-up
 * counts whatever became of it, so the answer says nothing about the address.
 * p_ip: an IPv4 address, or an IPv6 /64 (the site's visitorKey). A network is an
 * IPv4 /24 or an IPv6 /48. Call it with the sign-up lock held.
 */
CREATE FUNCTION public.event_alert_count_signup(p_ip text)
RETURNS bigint LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    key text := (SELECT s.token_key FROM public.event_alert_settings s);
    network text := coalesce(p_ip, 'unknown');
    visitor_hash text;
    net_hash text;
    hourly int;
    visitor_waiting int;
    network_waiting int;
    network_total int;
    attempt bigint;
BEGIN
    IF pg_input_is_valid(network, 'inet') THEN
        network := pg_catalog.network(set_masklen(network::inet, CASE family(network::inet) WHEN 4 THEN 24 ELSE 48 END))::text;
    END IF;
    visitor_hash := encode(extensions.hmac(coalesce(p_ip, 'unknown'), key, 'sha256'), 'hex');
    net_hash := encode(extensions.hmac('network ' || network, key, 'sha256'), 'hex');

    SELECT count(*) FILTER (WHERE a.ip_hash = visitor_hash AND a.created_at > now() - interval '1 hour'),
           count(*) FILTER (WHERE a.ip_hash = visitor_hash AND t.used_at IS NULL),
           count(*) FILTER (WHERE t.used_at IS NULL),
           count(*)
    INTO hourly, visitor_waiting, network_waiting, network_total
    FROM public.event_alert_signup_attempts a
    LEFT JOIN public.event_alert_tokens t ON t.id = a.confirm_id
    WHERE a.network_hash = net_hash AND a.created_at > now() - interval '24 hours';
    IF hourly >= 10 OR visitor_waiting >= 5 OR network_waiting >= 10 OR network_total >= 20 THEN RETURN NULL; END IF;

    INSERT INTO public.event_alert_signup_attempts (ip_hash, network_hash) VALUES (visitor_hash, net_hash)
    RETURNING id INTO attempt;
    RETURN attempt;
END $$;

/*
 * Whether an address may get another confirmation now: three a day at most. Someone who
 * already gets the email gets one at a time, so sign-ups by others don't fill their inbox:
 * a spam report would end their subscription, here and at the provider.
 */
CREATE FUNCTION public.event_alert_may_confirm(p_subscription public.event_alert_subscriptions)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT p_subscription.status <> 'suppressed'
       AND count(*) FILTER (WHERE t.created_at > now() - interval '24 hours') < 3
       AND (p_subscription.status <> 'active'
            OR count(*) FILTER (WHERE t.used_at IS NULL AND t.expires_at > now()
                                      AND t.send_status IS DISTINCT FROM 'failed') = 0)
    FROM public.event_alert_tokens t
    WHERE t.subscription_id = p_subscription.id AND t.purpose = 'confirm'
$$;

/*
 * Returns ok | invalid | slow_down | busy | closed. None of them depends on whether
 * the address is known: 'ok' also covers an address that gets no email because it
 * bounced, complained, has had enough confirmations, or isn't a test address.
 * An active subscriber's topics stay as they are until the new link is confirmed.
 */
CREATE FUNCTION public.event_alert_subscribe(p_email text, p_tag_ids bigint[], p_ip text, p_consent_version text)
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
        (id, subscription_id, purpose, token_hash, tag_ids, consent_version, expires_at, send_status)
    VALUES (token_id, sub.id, 'confirm', public.event_alert_token_hash(public.event_alert_token_value(token_id)),
            topics, p_consent_version, now() + interval '48 hours', 'queued');
    UPDATE public.event_alert_signup_attempts SET confirm_id = token_id WHERE id = attempt;
    RETURN 'ok';
END $$;

/* What a link's page shows before anyone presses a button. Changes nothing. */
CREATE FUNCTION public.event_alert_link(p_token text, p_purpose text)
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
            'topics', to_jsonb(CASE WHEN t.purpose = 'confirm' THEN t.tag_ids ELSE ARRAY(
                SELECT st.tag_id FROM public.event_alert_subscription_tags st
                WHERE st.subscription_id = sub.id ORDER BY st.tag_id) END))
        FROM public.event_alert_tokens t
        JOIN public.event_alert_subscriptions sub ON sub.id = t.subscription_id
        WHERE t.token_hash = public.event_alert_token_hash(p_token) AND t.purpose = p_purpose
    ), '{"state":"unknown"}')
$$;

CREATE FUNCTION public.event_alert_confirm(p_token text)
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
        consent_version = t.consent_version, unsubscribed_at = NULL
    WHERE id = sub.id;
    DELETE FROM public.event_alert_subscription_tags WHERE subscription_id = sub.id;
    INSERT INTO public.event_alert_subscription_tags (subscription_id, tag_id)
    SELECT sub.id, g.id FROM public.tags g WHERE g.id = ANY (t.tag_ids) AND g.kind = 'topic' AND g.is_canonical;
    -- This link, and any older one still waiting.
    UPDATE public.event_alert_tokens SET used_at = now()
    WHERE subscription_id = sub.id AND purpose = 'confirm' AND used_at IS NULL AND created_at <= t.created_at;
    RETURN link || '{"state":"confirmed"}';
END $$;

/* Saves topics and spends the link. next_token lets the open page save again for an hour. */
CREATE FUNCTION public.event_alert_set_topics(p_token text, p_tag_ids bigint[])
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    t public.event_alert_tokens;
    link jsonb;
    topics bigint[];
BEGIN
    PERFORM 1 FROM public.event_alert_subscriptions s
    WHERE s.id = (SELECT k.subscription_id FROM public.event_alert_tokens k
                  WHERE k.token_hash = public.event_alert_token_hash(p_token) AND k.purpose = 'manage')
    FOR UPDATE;
    link := public.event_alert_link(p_token, 'manage');
    IF link ->> 'state' <> 'ready' THEN RETURN link; END IF;
    SELECT array_agg(g.id ORDER BY g.id) INTO topics
    FROM public.tags g WHERE g.id = ANY (p_tag_ids) AND g.kind = 'topic' AND g.is_canonical;
    IF topics IS NULL THEN RETURN link || '{"state":"no_topics"}'; END IF;

    UPDATE public.event_alert_tokens SET used_at = now()
    WHERE token_hash = public.event_alert_token_hash(p_token) RETURNING * INTO t;
    DELETE FROM public.event_alert_subscription_tags WHERE subscription_id = t.subscription_id;
    INSERT INTO public.event_alert_subscription_tags (subscription_id, tag_id) SELECT t.subscription_id, unnest(topics);
    RETURN link || jsonb_build_object('state', 'saved', 'topics', to_jsonb(topics), 'next_token',
        public.event_alert_new_token(t.subscription_id, 'manage', NULL, interval '1 hour'));
END $$;

/*
 * Leaving always works: an unsubscribe link can be used more than once, also after
 * signing up again, and a manage page can unsubscribe too.
 */
CREATE FUNCTION public.event_alert_unsubscribe(p_token text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    t public.event_alert_tokens;
    link jsonb;
BEGIN
    SELECT * INTO t FROM public.event_alert_tokens k
    WHERE k.token_hash = public.event_alert_token_hash(p_token) AND k.purpose IN ('manage', 'unsubscribe');
    IF t.id IS NULL THEN RETURN '{"state":"unknown"}'; END IF;
    PERFORM 1 FROM public.event_alert_subscriptions s WHERE s.id = t.subscription_id FOR UPDATE;
    link := public.event_alert_link(p_token, t.purpose);
    IF link ->> 'state' <> 'ready' THEN RETURN link; END IF;

    UPDATE public.event_alert_subscriptions
    SET status = 'unsubscribed', unsubscribed_at = now()
    WHERE id = t.subscription_id AND status IN ('pending', 'active');
    UPDATE public.event_alert_tokens SET used_at = now()
    WHERE subscription_id = t.subscription_id AND used_at IS NULL AND (id = t.id OR purpose = 'confirm');
    UPDATE public.event_alert_digests SET status = 'cancelled'
    WHERE subscription_id = t.subscription_id AND status IN ('retry', 'uncertain');
    RETURN link || '{"state":"unsubscribed"}';
END $$;


-- ----------------------------------------------------------------------------
-- 5. Which events go in
-- ----------------------------------------------------------------------------

/*
 * Published events still ahead, in any of these topics, soonest first.
 *   * Only topics a person set (event_tags.source = 'manual').
 *   * Only events with a public link to check, which is what the site calls anything
 *     but "Needs review".
 *   * Not one this subscriber was sent, and not a same-day copy of it that ingest
 *     missed (the site's dedupeEvents rule: same name, same day in Manila).
 * p_subscription_id may be null, to preview topics on their own.
 */
CREATE FUNCTION public.event_alert_matches(p_subscription_id uuid, p_tag_ids bigint[], p_now timestamptz DEFAULT now())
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
        WHERE e.status = 'published'
          AND e.start_time > p_now
          AND EXISTS (
              SELECT 1 FROM public.event_tags et JOIN public.tags t ON t.id = et.tag_id
              WHERE et.event_id = e.id AND et.tag_id = ANY (p_tag_ids) AND et.source = 'manual'
                AND t.kind = 'topic' AND t.is_canonical)
          AND NOT EXISTS (
              SELECT 1 FROM public.event_alert_delivered_events d JOIN public.events seen ON seen.id = d.event_id
              WHERE d.subscription_id = p_subscription_id
                AND (d.event_id = e.id OR (
                    lower(btrim(seen.name)) = lower(btrim(e.name))
                    AND (seen.start_time AT TIME ZONE 'Asia/Manila')::date = (e.start_time AT TIME ZONE 'Asia/Manila')::date)))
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
        'topics', (SELECT jsonb_agg(t.name ORDER BY t.name) FROM public.event_tags et JOIN public.tags t ON t.id = et.tag_id
                   WHERE et.event_id = p.id AND et.tag_id = ANY (p_tag_ids) AND et.source = 'manual')
    ) ORDER BY p.start_time, p.id), '[]')
    FROM picked p
$$;

CREATE FUNCTION public.event_alert_week(p_now timestamptz DEFAULT now())
RETURNS TABLE (week_start date, opens_at timestamptz, closes_at timestamptz)
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
    -- Closes after 12 hours: the provider remembers a retry's key for 24.
    SELECT w.monday::date, o.at, o.at + interval '12 hours'
    FROM (SELECT date_trunc('week', p_now AT TIME ZONE 'Asia/Manila') AS monday) w
    CROSS JOIN LATERAL (SELECT (w.monday + interval '9 hours') AT TIME ZONE 'Asia/Manila' AS at) o
$$;


-- ----------------------------------------------------------------------------
-- 6. Sending: claim, then report back
-- ----------------------------------------------------------------------------

/*
 * Hands out up to p_limit digests to send, each to one caller only. Work left from an
 * earlier try comes first. A new digest's events are picked here, seconds before it goes.
 * In test mode the Monday window is ignored, so a test can run any day.
 */
CREATE FUNCTION public.event_alert_claim_digests(p_limit int, p_now timestamptz DEFAULT now())
RETURNS TABLE (digest_id uuid, email text, week_start date, events jsonb, manage_token text, unsubscribe_token text)
LANGUAGE plpgsql SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
    s public.event_alert_settings;
    w record;
    rec record;
    found jsonb;
    given int := 0;
BEGIN
    SELECT * INTO s FROM public.event_alert_settings;
    SELECT * INTO w FROM public.event_alert_week(p_now);
    IF s.mode = 'off' OR (s.mode = 'live' AND (p_now < w.opens_at OR p_now >= w.closes_at)) THEN RETURN; END IF;

    FOR rec IN
        SELECT d.id, d.subscription_id, d.status, d.maybe_sent, d.events, sub.email
        FROM public.event_alert_digests d
        JOIN public.event_alert_subscriptions sub ON sub.id = d.subscription_id AND sub.status = 'active'
        WHERE d.week_start = w.week_start AND d.attempts < 6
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
                WHERE st.subscription_id = rec.subscription_id), p_now);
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

    FOR rec IN
        SELECT sub.id, sub.email
        FROM public.event_alert_subscriptions sub
        WHERE sub.status = 'active'
          AND (s.mode = 'test' OR sub.confirmed_at < w.opens_at)
          AND (s.mode = 'live' OR EXISTS (SELECT 1 FROM unnest(s.test_recipients) r WHERE lower(btrim(r)) = sub.email))
          AND NOT EXISTS (SELECT 1 FROM public.event_alert_digests d
                          WHERE d.subscription_id = sub.id AND d.week_start = w.week_start)
        ORDER BY sub.confirmed_at, sub.id
        FOR UPDATE OF sub SKIP LOCKED
    LOOP
        EXIT WHEN given >= p_limit;
        found := public.event_alert_matches(rec.id, ARRAY(
            SELECT st.tag_id FROM public.event_alert_subscription_tags st WHERE st.subscription_id = rec.id), p_now);
        INSERT INTO public.event_alert_digests (subscription_id, week_start, status, events, attempts, claimed_at)
        VALUES (rec.id, w.week_start, CASE WHEN found = '[]' THEN 'skipped' ELSE 'sending' END, found,
                CASE WHEN found = '[]' THEN 0 ELSE 1 END, p_now)
        ON CONFLICT (subscription_id, week_start) DO NOTHING
        RETURNING id INTO digest_id;
        CONTINUE WHEN digest_id IS NULL OR found = '[]';
        given := given + 1;
        email := rec.email; week_start := w.week_start; events := found;
        manage_token := public.event_alert_new_token(rec.id, 'manage', digest_id, interval '90 days');
        unsubscribe_token := public.event_alert_new_token(rec.id, 'unsubscribe', digest_id, interval '1 year');
        RETURN NEXT;
    END LOOP;
END $$;

/* The events of a sent digest are never sent to that subscriber again. */
CREATE FUNCTION public.event_alert_digest_sent(p_digest_id uuid, p_provider_id text)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
    UPDATE public.event_alert_digests
    SET status = 'sent', sent_at = coalesce(sent_at, now()), provider_id = coalesce(p_provider_id, provider_id),
        last_error = NULL
    WHERE id = p_digest_id;
    INSERT INTO public.event_alert_delivered_events (subscription_id, event_id, digest_id)
    SELECT d.subscription_id, e.id, d.id
    FROM public.event_alert_digests d
    CROSS JOIN LATERAL jsonb_array_elements(d.events) item
    JOIN public.events e ON e.id = (item ->> 'id')::bigint
    WHERE d.id = p_digest_id
    ON CONFLICT DO NOTHING;
$$;

/*
 * p_outcome: sent | deferred (refused for now, surely not sent; doesn't count as a try)
 *          | uncertain (no clear answer) | failed (refused for good).
 */
CREATE FUNCTION public.event_alert_finish_digest(p_digest_id uuid, p_outcome text, p_provider_id text DEFAULT NULL,
                                                 p_error text DEFAULT NULL, p_wait interval DEFAULT interval '5 minutes')
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF p_outcome = 'sent' THEN
        IF p_provider_id IS NULL THEN RAISE EXCEPTION 'a sent digest needs the provider''s id'; END IF;
        PERFORM public.event_alert_digest_sent(p_digest_id, p_provider_id);
        RETURN;
    ELSIF p_outcome NOT IN ('deferred', 'uncertain', 'failed') THEN
        RAISE EXCEPTION 'unknown outcome %', p_outcome;
    END IF;
    -- Only while still claimed: the webhook may already have said it was delivered.
    UPDATE public.event_alert_digests d
    SET status = CASE WHEN sub.status <> 'active' THEN 'cancelled'
                      WHEN p_outcome = 'deferred' THEN CASE WHEN d.maybe_sent THEN 'uncertain' ELSE 'retry' END
                      ELSE p_outcome END,
        attempts = d.attempts - CASE WHEN p_outcome = 'deferred' THEN 1 ELSE 0 END,
        maybe_sent = d.maybe_sent OR p_outcome = 'uncertain',
        next_attempt_at = now() + p_wait, last_error = left(p_error, 300)
    FROM public.event_alert_subscriptions sub
    WHERE d.id = p_digest_id AND sub.id = d.subscription_id AND d.status = 'sending';
END $$;

CREATE FUNCTION public.event_alert_claim_confirmations(p_limit int)
RETURNS TABLE (token_id uuid, email text, topics text[], token text)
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
        RETURNING t.id, t.subscription_id, t.tag_ids
    )
    SELECT c.id, sub.email,
           ARRAY(SELECT g.name FROM public.tags g WHERE g.id = ANY (c.tag_ids) ORDER BY g.name),
           public.event_alert_token_value(c.id)
    FROM claimed c JOIN public.event_alert_subscriptions sub ON sub.id = c.subscription_id;
END $$;

CREATE FUNCTION public.event_alert_finish_confirmation(p_token_id uuid, p_outcome text, p_provider_id text DEFAULT NULL,
                                                       p_error text DEFAULT NULL, p_wait interval DEFAULT interval '5 minutes')
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF p_outcome NOT IN ('sent', 'deferred', 'uncertain', 'failed') THEN
        RAISE EXCEPTION 'unknown outcome %', p_outcome;
    ELSIF p_outcome = 'sent' AND p_provider_id IS NULL THEN
        RAISE EXCEPTION 'a sent confirmation needs the provider''s id';
    END IF;
    UPDATE public.event_alert_tokens t
    SET send_status = CASE WHEN p_outcome = 'sent' THEN 'sent'
                           WHEN p_outcome = 'failed' OR (p_outcome = 'uncertain' AND t.attempts >= 5) THEN 'failed'
                           ELSE 'queued' END,
        attempts = t.attempts - CASE WHEN p_outcome = 'deferred' THEN 1 ELSE 0 END,
        provider_id = coalesce(p_provider_id, t.provider_id),
        next_attempt_at = now() + p_wait,
        last_error = CASE WHEN p_outcome = 'sent' THEN NULL ELSE left(p_error, 300) END
    WHERE t.id = p_token_id AND t.send_status = 'sending';
END $$;

/*
 * What the provider says later. p_ref is the digest's or the confirmation's id.
 * delivered: settles an uncertain digest. bounce, complaint: that address gets nothing more.
 * failed: accepted, then not sent after all, so its events may go out next week.
 */
CREATE FUNCTION public.event_alert_provider_report(p_kind text, p_ref uuid, p_provider_id text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    subscription uuid;
    is_digest boolean;
BEGIN
    SELECT d.subscription_id INTO subscription FROM public.event_alert_digests d WHERE d.id = p_ref;
    is_digest := subscription IS NOT NULL;
    IF NOT is_digest THEN
        SELECT t.subscription_id INTO subscription FROM public.event_alert_tokens t WHERE t.id = p_ref AND t.purpose = 'confirm';
    END IF;
    IF subscription IS NULL THEN RETURN 'unknown'; END IF;
    PERFORM 1 FROM public.event_alert_subscriptions WHERE id = subscription FOR UPDATE;

    IF p_kind = 'delivered' THEN
        IF is_digest THEN
            PERFORM public.event_alert_digest_sent(p_ref, p_provider_id);
        ELSE
            UPDATE public.event_alert_tokens SET send_status = 'sent', provider_id = coalesce(p_provider_id, provider_id)
            WHERE id = p_ref;
        END IF;
    ELSIF p_kind IN ('bounce', 'complaint') THEN
        UPDATE public.event_alert_subscriptions
        SET status = 'suppressed', suppressed_at = now(), suppressed_reason = p_kind
        WHERE id = subscription AND status <> 'suppressed';
        UPDATE public.event_alert_digests SET status = 'cancelled'
        WHERE subscription_id = subscription AND status IN ('retry', 'uncertain');
    ELSIF p_kind = 'failed' THEN
        IF is_digest THEN
            UPDATE public.event_alert_digests SET status = 'failed', last_error = 'The provider accepted it, then failed to send it'
            WHERE id = p_ref;
            DELETE FROM public.event_alert_delivered_events WHERE digest_id = p_ref;
        ELSE
            UPDATE public.event_alert_tokens SET send_status = 'failed' WHERE id = p_ref;
        END IF;
    ELSE
        RAISE EXCEPTION 'unknown report %', p_kind;
    END IF;
    RETURN 'ok';
END $$;


-- ----------------------------------------------------------------------------
-- 7. For the admin
-- ----------------------------------------------------------------------------

/* Counts only, never an address. next_digest is a dry run: it saves and sends nothing. */
CREATE FUNCTION public.event_alert_metrics()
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
            SELECT st.tag_id FROM public.event_alert_subscription_tags st WHERE st.subscription_id = sub.id))) AS n
        FROM public.event_alert_subscriptions sub WHERE sub.status = 'active'
    )
    SELECT jsonb_build_object(
        'mode', (SELECT mode FROM public.event_alert_settings),
        'active', c.active, 'pending', c.pending, 'suppressed', c.suppressed,
        'confirmed_30d', c.confirmed_30d, 'unsubscribed_30d', c.unsubscribed_30d,
        'unsubscribe_rate_30d', round(100.0 * c.unsubscribed_30d / nullif(c.active + c.unsubscribed_30d, 0), 1),
        'confirmations_failed', (SELECT count(*) FROM public.event_alert_tokens WHERE send_status = 'failed'),
        'next_digest', (SELECT jsonb_build_object('emails', count(*) FILTER (WHERE n > 0),
                                                  'nothing_new', count(*) FILTER (WHERE n = 0)) FROM would),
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
                      FROM public.event_alert_digests d GROUP BY d.week_start ORDER BY d.week_start DESC LIMIT 4) w))
    FROM counts c
$$;

/*
 * Called when the admin merges a duplicate into another event, before the duplicate is
 * deleted. Whoever was sent the duplicate was sent the event, and its topics carry over.
 */
CREATE FUNCTION public.event_alert_merge_event(p_from bigint, p_into bigint)
RETURNS void LANGUAGE sql SET search_path = '' AS $$
    INSERT INTO public.event_alert_delivered_events (subscription_id, event_id, digest_id)
    SELECT subscription_id, p_into, digest_id FROM public.event_alert_delivered_events WHERE event_id = p_from
    ON CONFLICT DO NOTHING;
    INSERT INTO public.event_tags (event_id, tag_id, source, confidence)
    SELECT p_into, tag_id, source, confidence FROM public.event_tags WHERE event_id = p_from
    ON CONFLICT (event_id, tag_id) DO UPDATE SET source = 'manual' WHERE EXCLUDED.source = 'manual';
$$;


-- ----------------------------------------------------------------------------
-- 8. Schedule
-- ----------------------------------------------------------------------------

/* Asks the Edge Function to send what is waiting. The queue is the tables, so a lost call is harmless. */
CREATE FUNCTION private.call_event_alerts(p_action text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    s public.event_alert_settings;
    jwt text;
BEGIN
    SELECT * INTO s FROM public.event_alert_settings;
    SELECT value INTO jwt FROM public.app_secrets WHERE name = 'internal_fn_jwt';
    IF s.mode = 'off' THEN RETURN; END IF;
    IF jwt IS NULL THEN
        RAISE WARNING 'app_secrets.internal_fn_jwt is not set, so no event alert can be sent';
        RETURN;
    END IF;
    PERFORM net.http_post(
        url := s.functions_url || '/event-alerts',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || jwt,
                                      'x-event-alerts-key', s.function_key),
        body := jsonb_build_object('action', p_action),
        timeout_milliseconds := 60000);
END $$;

CREATE FUNCTION private.on_event_alert_confirmation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.call_event_alerts('confirmations');
    RETURN NULL;
END $$;
CREATE TRIGGER send_event_alert_confirmation
    AFTER INSERT ON public.event_alert_tokens
    FOR EACH ROW WHEN (NEW.purpose = 'confirm')
    EXECUTE FUNCTION private.on_event_alert_confirmation();

/* Anything a new confirmation's own call didn't get through. */
CREATE FUNCTION private.retry_event_alert_confirmations()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    SELECT private.call_event_alerts('confirmations')
    WHERE EXISTS (SELECT 1 FROM public.event_alert_tokens t
                  WHERE t.send_status IN ('queued', 'sending') AND t.used_at IS NULL AND t.expires_at > now() AND t.attempts < 5)
$$;

CREATE FUNCTION private.clean_event_alerts()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
    UPDATE public.event_alert_digests d
    SET status = 'failed', last_error = coalesce(d.last_error, 'No answer before the week closed')
    WHERE d.status IN ('sending', 'retry', 'uncertain') AND d.created_at < now() - interval '24 hours';
    DELETE FROM public.event_alert_signup_attempts WHERE created_at < now() - interval '1 day';
    DELETE FROM public.event_alert_tokens WHERE expires_at < now() - interval '1 day';
    -- Never confirmed: gone within a week. Left: gone within 30 days.
    DELETE FROM public.event_alert_subscriptions WHERE status = 'pending' AND created_at < now() - interval '7 days'
        AND NOT EXISTS (SELECT 1 FROM public.event_alert_tokens t WHERE t.subscription_id = event_alert_subscriptions.id);
    DELETE FROM public.event_alert_subscriptions WHERE status = 'unsubscribed' AND unsubscribed_at < now() - interval '29 days';
$$;

-- Manila has no daylight saving time, so 9:00 AM there is always 01:00 UTC.
-- The repeats until 12:55 UTC finish a long list and retry; with nothing left they claim nothing.
SELECT cron.schedule('send-event-alert-digests', '*/5 1-12 * * 1', $$SELECT private.call_event_alerts('digests')$$);
SELECT cron.schedule('retry-event-alert-confirmations', '*/5 * * * *', $$SELECT private.retry_event_alert_confirmations()$$);
SELECT cron.schedule('clean-event-alerts', '20 19 * * *', $$SELECT private.clean_event_alerts()$$);
