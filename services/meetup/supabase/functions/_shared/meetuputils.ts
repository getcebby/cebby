import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { httpFailure, type LinkProbe, type ReadFailure } from '@service/core/supabase/shared/health-checks.ts';
import { isOnlinePlace } from '@service/core/supabase/shared/event-format.ts';
import { MeetupEvent, MeetupGroup, MeetupVenue } from './types.ts';

const MEETUP_BASE = 'https://www.meetup.com';
const MEETUP_HOSTS = new Set(['meetup.com', 'www.meetup.com']);

// Meetup serves stripped HTML to obvious crawlers — same playbook as Luma.
// A real Chrome UA gets us the same payload a normal user would see, which
// is what the __NEXT_DATA__ extraction depends on.
const USER_AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36';

const HTML_HEADERS = {
    'User-Agent': USER_AGENT,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.5',
};

// Polite gap between per-event detail fetches. Matches the n8n
// "Wait (Rate Limit)1" node's 2s cadence; we use 1.5s to align with
// Luma's EVENT_FETCH_GAP_MS. Bumping this is the first knob to turn if
// Meetup starts rate-limiting.
const EVENT_FETCH_GAP_MS = 1500;

// --- Apollo state shape (subset we use) -----------------------------------------

interface ApolloRef {
    __ref: string;
}

interface ApolloEventEdge {
    node?: ApolloRef;
}

interface ApolloEventsConnection {
    edges?: ApolloEventEdge[];
    totalCount?: number;
}

interface ApolloEvent {
    id?: string;
    title?: string;
    description?: string;
    eventUrl?: string;
    dateTime?: string;
    endTime?: string;
    timezone?: string;
    maxTickets?: number;
    group?: ApolloRef;
    venue?: ApolloRef | ApolloVenue;
    featuredEventPhoto?: ApolloRef | { highResUrl?: string; baseUrl?: string };
    /** rsvps connections keyed by filter, e.g. `rsvps({"filter":{"rsvpStatus":"YES"}})`. */
    [k: string]: unknown;
}

interface ApolloGroup {
    id?: string;
    name?: string;
    urlname?: string;
    city?: string;
    [k: string]: unknown; // events(...) connection keys live here too
}

interface ApolloVenue {
    name?: string | null;
    address?: string | null;
    city?: string | null;
    lat?: number | null;
    lng?: number | null;
    /** Some Meetup payloads use `lon` instead of `lng`. Defensive both ways. */
    lon?: number | null;
}

interface ApolloPhoto {
    highResUrl?: string;
    baseUrl?: string;
}

type ApolloState = Record<
    string,
    ApolloEvent | ApolloGroup | ApolloVenue | ApolloPhoto | ApolloEventsConnection | unknown
>;

interface NextData {
    props?: {
        pageProps?: {
            __APOLLO_STATE__?: ApolloState;
        };
    };
}

// --- HTML / NEXT_DATA helpers ---------------------------------------------------

const NEXT_DATA_RE = /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;

function parseNextData(html: string): NextData | null {
    const match = html.match(NEXT_DATA_RE);
    if (!match) return null;
    try {
        return JSON.parse(match[1].replace(/[\r\n]+/g, '').trim()) as NextData;
    } catch (err) {
        console.warn('[meetup] failed to parse __NEXT_DATA__:', err instanceof Error ? err.message : err);
        return null;
    }
}

/** A fetched page, or why it couldn't be fetched (for the cron's health row). */
type PageFetch = { html: string; failure?: undefined } | { html?: undefined; failure: ReadFailure };

async function fetchPage(url: string, label: string): Promise<PageFetch> {
    let res: Response;
    try {
        res = await fetch(url, { headers: HTML_HEADERS, redirect: 'follow' });
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`[meetup] network error for ${label} ${url}:`, message);
        return { failure: { code: 'fetch_failed', detail: `${label} page: ${message}` } };
    }
    if (!res.ok) {
        console.warn(`[meetup] fetch ${label} ${url} → HTTP ${res.status}`);
        return { failure: httpFailure(res.status, `${label} page`) };
    }
    return { html: await res.text() };
}

async function fetchHtml(url: string, label: string): Promise<string | null> {
    return (await fetchPage(url, label)).html ?? null;
}

// --- URL helpers ----------------------------------------------------------------

export function normalizeMeetupPath(input: string): string {
    return input
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/^www\.meetup\.com\//i, '')
        .replace(/^meetup\.com\//i, '')
        .replace(/^\/+/, '')
        .replace(/[?#].*$/, '')
        .replace(/\/+$/, '');
}

export function eventUrlFromIds(urlname: string, eventId: string): string {
    return `${MEETUP_BASE}/${urlname}/events/${eventId}/`;
}

export function normalizeMeetupEventUrl(input: string): string | null {
    try {
        const url = new URL(input, MEETUP_BASE);
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
        if (!MEETUP_HOSTS.has(url.hostname.toLowerCase())) return null;

        const match = url.pathname.match(/^\/([^/]+)\/events\/([^/?#]+)\/?$/i);
        if (!match) return null;

        url.protocol = 'https:';
        url.hostname = 'www.meetup.com';
        url.pathname = `/${match[1]}/events/${match[2]}/`;
        url.search = '';
        url.hash = '';
        return url.toString();
    } catch {
        return null;
    }
}

function extractEventIdFromUrl(eventUrl: string | undefined): string | null {
    if (!eventUrl) return null;
    const m = eventUrl.match(/\/events\/([^/?#]+)/);
    return m ? m[1] : null;
}

function resolveRef<T>(state: ApolloState, ref: ApolloRef | T | undefined): T | null {
    if (!ref) return null;
    if (typeof ref === 'object' && ref !== null && '__ref' in (ref as Record<string, unknown>)) {
        const key = (ref as ApolloRef).__ref;
        return (state[key] as T) ?? null;
    }
    return ref as T;
}

// --- Event-list extraction (group page) ----------------------------------------

interface EventStub {
    eventId: string;
    eventUrl: string;
}

/**
 * Walk the Apollo state on a group's events page and return refs to the
 * upcoming events. Mirrors the n8n "Extract Event URLs from Group Page" node:
 * prefer Group entities' `events(...)` connections (which carry the upcoming
 * filter applied by the page); fall back to walking every Event entity.
 */
/**
 * A group Meetup no longer has: the page still renders (another group's or a
 * generic page), but its Apollo query for this urlname came back null.
 */
function isMissingGroupPage(html: string): boolean {
    const root = parseNextData(html)?.props?.pageProps?.__APOLLO_STATE__?.ROOT_QUERY as
        | Record<string, unknown>
        | undefined;
    if (!root) return false;
    return Object.keys(root).some((key) => key.startsWith('groupByUrlname') && root[key] === null);
}

function extractEventStubsFromGroupPage(html: string): EventStub[] | null {
    const nextData = parseNextData(html);
    const state = nextData?.props?.pageProps?.__APOLLO_STATE__;
    // No Apollo state, or state without the group itself, means the page wasn't
    // understood, unlike a group with no events (its Group entity is always there).
    if (!state || !Object.keys(state).some((key) => key.startsWith('Group:'))) return null;

    const seen = new Set<string>();
    const out: EventStub[] = [];

    const pushFromEventUrl = (eventUrl: string | undefined) => {
        const normalizedUrl = eventUrl ? normalizeMeetupEventUrl(eventUrl) : null;
        const id = extractEventIdFromUrl(normalizedUrl ?? undefined);
        if (!id || seen.has(id)) return;
        seen.add(id);
        out.push({ eventId: id, eventUrl: normalizedUrl! });
    };

    // Method 1: Group entities have GraphQL-keyed events(...) connections
    // whose edges point at Event entities by __ref. These reflect the
    // page's "upcoming events" filter as applied server-side.
    // Some connections carry only a count (drafts, the past-events total);
    // the event lists always carry edges, empty when there are no events.
    let sawEventList = false;
    for (const key of Object.keys(state)) {
        if (!key.startsWith('Group:')) continue;
        const group = state[key] as ApolloGroup;
        for (const prop of Object.keys(group)) {
            if (!prop.startsWith('events(')) continue;
            const conn = group[prop] as ApolloEventsConnection | undefined;
            if (!Array.isArray(conn?.edges)) continue;
            sawEventList = true;
            for (const edge of conn.edges) {
                const eventEntity = resolveRef<ApolloEvent>(state, edge.node);
                pushFromEventUrl(eventEntity?.eventUrl);
            }
        }
    }

    if (out.length > 0) return out;

    // Method 2: walk all Event: entries directly. Used when the group page
    // doesn't expose its events connection in the Apollo state shape we
    // expect (newer Apollo cache layouts, A/B variations).
    for (const key of Object.keys(state)) {
        if (!key.startsWith('Event:')) continue;
        const event = state[key] as ApolloEvent;
        pushFromEventUrl(event.eventUrl);
    }

    // No event list and no events anywhere: the page changed shape, so it
    // wasn't understood, rather than being a group with nothing on.
    if (!sawEventList && out.length === 0) return null;
    return out;
}

// --- Event detail extraction ---------------------------------------------------

function readGoingCount(event: ApolloEvent): number | null {
    // rsvps connections are keyed by filter args, e.g.
    //   rsvps({"filter":{"rsvpStatus":"YES"},...})
    // The exact JSON varies by paging args; we match the YES filter by substring.
    for (const key of Object.keys(event)) {
        if (!key.startsWith('rsvps(')) continue;
        if (!key.includes('YES')) continue;
        const conn = event[key] as { totalCount?: number } | undefined;
        if (typeof conn?.totalCount === 'number') return conn.totalCount;
    }
    // Older shapes occasionally surface a flat going.totalCount.
    const fallback = event as unknown as { going?: { totalCount?: number }; goingCount?: { totalCount?: number } };
    return fallback.going?.totalCount ?? fallback.goingCount?.totalCount ?? null;
}

function readPhotoUrl(event: ApolloEvent, state: ApolloState): string | null {
    const inline = event.featuredEventPhoto;
    if (inline && typeof inline === 'object') {
        // Direct object case (some payloads).
        if ('highResUrl' in inline && typeof (inline as ApolloPhoto).highResUrl === 'string') {
            return (inline as ApolloPhoto).highResUrl ?? null;
        }
        if ('baseUrl' in inline && typeof (inline as ApolloPhoto).baseUrl === 'string') {
            return (inline as ApolloPhoto).baseUrl ?? null;
        }
        // Reference case.
        if ('__ref' in (inline as Record<string, unknown>)) {
            const photo = resolveRef<ApolloPhoto>(state, inline as ApolloRef);
            return photo?.highResUrl ?? photo?.baseUrl ?? null;
        }
    }
    return null;
}

function readVenue(event: ApolloEvent, state: ApolloState): MeetupVenue | null {
    const venue = resolveRef<ApolloVenue>(state, event.venue);
    if (!venue) return null;
    return {
        name: venue.name ?? null,
        address: venue.address ?? null,
        city: venue.city ?? null,
        lat: typeof venue.lat === 'number' ? venue.lat : null,
        lng: typeof venue.lng === 'number' ? venue.lng : (typeof venue.lon === 'number' ? venue.lon : null),
    };
}

function buildLocationString(venue: MeetupVenue | null, group: MeetupGroup): string | null {
    if (!venue) return 'Online';
    if (venue.name) {
        const parts = [venue.name];
        if (venue.address) parts.push(venue.address);
        if (venue.city && venue.city !== 'Cebu City') parts.push(venue.city);
        return parts.join(', ');
    }
    if (venue.address) return `${venue.address}, ${venue.city ?? 'Cebu City'}`;
    return venue.city ?? group.city ?? 'Cebu City, Philippines';
}

// Strip out the most common HTML entities + Markdown emphasis. Meetup's
// description field is rich-text-as-HTML — leaving the tags raw makes the
// PWA render them as visible escapes. We also collapse markdown that doesn't
// add value (bold/italic/links) so the description stays readable in plain
// text. Matches the n8n "Prepare Event Data for Supabase1" cleanup.
function cleanDescription(raw: string | undefined | null): string | null {
    if (!raw) return null;
    const cleaned = raw
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/_([^_]+)_/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .trim()
        .substring(0, 5000);
    return cleaned || null;
}

function isFutureEvent(dateTime: string | undefined, now: Date): boolean {
    if (!dateTime) return false;
    const d = new Date(dateTime).getTime();
    if (!Number.isFinite(d)) return false;
    return d > now.getTime();
}

/**
 * Pull a single event from a meetup.com event detail page. Returns null when
 * the page lacks the Event entity, or when the event is in the past.
 */
export async function fetchMeetupEvent(eventUrl: string): Promise<MeetupEvent | null> {
    const normalizedEventUrl = normalizeMeetupEventUrl(eventUrl);
    if (!normalizedEventUrl) {
        console.warn(`[meetup] invalid meetup event URL: ${eventUrl}`);
        return null;
    }

    const html = await fetchHtml(normalizedEventUrl, 'event');
    if (!html) return null;
    return parseMeetupEventHtml(html, normalizedEventUrl, { allowPast: false });
}

/**
 * Extract one event from its detail page. Imports pass `allowPast: false`, so
 * past events come back null; the link check passes true, since a past event
 * still proves the page parses.
 */
export function parseMeetupEventHtml(
    html: string,
    normalizedEventUrl: string,
    opts: { allowPast: boolean },
): MeetupEvent | null {
    const nextData = parseNextData(html);
    const state = nextData?.props?.pageProps?.__APOLLO_STATE__;
    if (!state) {
        console.warn(`[meetup] no __APOLLO_STATE__ on ${normalizedEventUrl}`);
        return null;
    }

    const eventId = extractEventIdFromUrl(normalizedEventUrl);
    if (!eventId) return null;

    // Find the matching Event entity. The key embeds the id, e.g.
    // `Event:314037992`, but Apollo cache layouts vary across versions, so
    // we match on substring rather than constructing the exact key.
    let event: ApolloEvent | null = null;
    for (const key of Object.keys(state)) {
        if (key.startsWith('Event:') && key.includes(eventId)) {
            event = state[key] as ApolloEvent;
            break;
        }
    }
    if (!event || !event.title || !event.dateTime) {
        console.warn(`[meetup] event ${eventId} not found or missing core fields on ${normalizedEventUrl}`);
        return null;
    }

    if (!opts.allowPast && !isFutureEvent(event.dateTime, new Date())) {
        // Past event — caller is bounded by upcoming-event count.
        return null;
    }

    const groupRef = resolveRef<ApolloGroup>(state, event.group);
    const group: MeetupGroup = {
        urlname: groupRef?.urlname ?? '',
        name: groupRef?.name ?? '',
        avatar: null,
        city: groupRef?.city ?? null,
    };
    if (!group.urlname || !group.name) {
        console.warn(`[meetup] event ${eventId} has no group attribution`);
        return null;
    }

    const venue = readVenue(event, state);
    const photo = readPhotoUrl(event, state);

    return {
        meetup_id: eventId,
        url: normalizedEventUrl,
        name: event.title,
        description: cleanDescription(event.description),
        start_time: event.dateTime,
        end_time: event.endTime ?? null,
        timezone: event.timezone ?? null,
        location: buildLocationString(venue, group),
        // Meetup's "Online event" venue has coordinates in Tuvalu.
        location_details: venue && venue.lat != null && venue.lng != null && !isOnlinePlace(venue.name)
            ? { latitude: venue.lat, longitude: venue.lng }
            : null,
        cover_photo: photo,
        group,
        going_count: readGoingCount(event),
        max_tickets: typeof event.maxTickets === 'number' ? event.maxTickets : null,
        venue,
    };
}

/**
 * Check-only read of one event page for the hourly link check: fetch and parse
 * like an import, save nothing. Only meetup.com event URLs are fetched; gone
 * pages are skipped; anything else unexpected throws.
 */
export async function probeMeetupEventPage(eventUrl: string): Promise<LinkProbe> {
    const url = normalizeMeetupEventUrl(eventUrl);
    if (!url) return { kind: 'skip', reason: 'not a Meetup event URL' };

    const res = await fetch(url, { headers: HTML_HEADERS, redirect: 'follow' });
    if (res.status === 404 || res.status === 410) {
        await res.body?.cancel();
        return { kind: 'skip', reason: `gone (HTTP ${res.status})` };
    }
    if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`HTTP ${res.status}`);
    }

    const event = parseMeetupEventHtml(await res.text(), url, { allowPast: true });
    if (!event) throw new Error('no event data on page');
    return { kind: 'parsed', fields: { name: event.name, start_time: event.start_time, location: event.location } };
}

// --- Public: list events for a group --------------------------------------------

/**
 * Fetch a group's events page and return fully-detailed upcoming events.
 * Per-event detail fetch is sequential with EVENT_FETCH_GAP_MS gap to avoid
 * tripping Meetup's bot defenses on busy groups.
 */
export async function fetchEventsForMeetupGroup(urlname: string): Promise<MeetupEvent[]> {
    return (await listEventsForMeetupGroup(urlname)).events;
}

/**
 * Like fetchEventsForMeetupGroup, plus whether the group page was read. The
 * cron records `pageRead` so a blocked or changed page no longer looks like a
 * group with no upcoming events.
 */
export async function listEventsForMeetupGroup(
    urlname: string,
): Promise<{ pageRead: boolean; events: MeetupEvent[]; readError?: ReadFailure }> {
    const slug = normalizeMeetupPath(urlname);
    const groupUrl = `${MEETUP_BASE}/${slug}/events/`;
    const page = await fetchPage(groupUrl, 'group');
    if (page.failure) return { pageRead: false, events: [], readError: page.failure };

    const stubs = extractEventStubsFromGroupPage(page.html);
    if (stubs === null) {
        if (isMissingGroupPage(page.html)) {
            console.warn(`[meetup] group ${slug} — Meetup has no such group`);
            return {
                pageRead: false,
                events: [],
                readError: { code: 'not_found', detail: `group ${slug}: Meetup has no such group` },
            };
        }
        const detail = `group ${slug}: events page not understood (no Apollo state, group or event list)`;
        console.warn(`[meetup] ${detail}`);
        return { pageRead: false, events: [], readError: { code: 'unexpected_page', detail } };
    }
    if (stubs.length === 0) {
        console.log(`[meetup] group ${slug} — no upcoming events`);
        return { pageRead: true, events: [] };
    }
    console.log(`[meetup] group ${slug} — ${stubs.length} candidate event(s); fetching details`);

    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const events: MeetupEvent[] = [];
    for (let i = 0; i < stubs.length; i++) {
        const stub = stubs[i];
        const detailed = await fetchMeetupEvent(stub.eventUrl);
        if (detailed) events.push(detailed);
        if (i < stubs.length - 1) await sleep(EVENT_FETCH_GAP_MS);
    }
    console.log(`[meetup] group ${slug} — ${events.length} future event(s) of ${stubs.length} stubs`);
    return { pageRead: true, events };
}
