/**
 * The public API (/api/v1, documented at /developers). Other sites build on
 * its shapes, which are in public-api-schema.ts.
 *
 * It leaves out descriptions and cover pictures on purpose. Those belong to the
 * organizers, and `url` and `sources` lead to them.
 */
import type { APIContext } from 'astro';
import { COMMUNITIES } from '../data/communities';
import type { EventFromDB } from '../types/database';
import { toManilaIso } from '../utils/date';
import { dedupeEvents } from '../utils/events';
import { getSourceLinks } from './event-attribution';
import type { ApiCommunity, ApiEvent, ErrorCode } from './public-api-schema';
import { supabase } from './supabase';

const SITE = 'https://www.getcebby.com';
/** The importers run every six hours, so a copy this old is still current. */
const FRESH_MS = 15 * 60_000;
/** An older copy is kept this long, to answer with when the database is down. */
const KEEP_SECONDS = 86_400;
/** How long a browser may keep an answer. */
const ANSWER_SECONDS = 300;
/** Supabase returns at most this many rows for one query. */
const DB_PAGE = 1000;

/** What is stored. Counts and next dates depend on the time, so they are worked out per request. */
type StoredCommunity = Omit<ApiCommunity, 'event_count' | 'last_event_at' | 'next_event_at'>;

export interface Directory {
    generated_at: string;
    events: ApiEvent[];
    communities: StoredCommunity[];
}

export interface AccountRow {
    account_id: string;
    name: string;
    organization_id: number | null;
    primary_photo: string | null;
}

export type EventRow = Pick<EventFromDB, 'name' | 'start_time' | 'end_time' | 'slug' | 'status' | 'source_links'> & {
    id: number;
    format: ApiEvent['format'];
    is_free: boolean | null;
    location: string | null;
    city: string | null;
    location_details: { latitude?: number | string; longitude?: number | string } | null;
    primary_source_link_id: number | null;
    organizers: { position: number; accounts: { account_id: string; name: string } | null }[];
};

/** Facebook's picture addresses stop working after some days, and Luma's stock picture isn't a logo. */
const isLastingLogo = (url: string | null): url is string =>
    !!url && !/\.fbcdn\.net\//.test(url) && !url.includes('/avatars-default/');

export function buildDirectory(accounts: AccountRow[], rows: EventRow[], now = new Date()): Directory {
    const communityOf = new Map<string, string>();
    const communities = COMMUNITIES.map(({ accounts: listed, accountPrefixes = [], ...community }) => {
        const own = accounts.filter(
            ({ account_id }) =>
                listed.includes(account_id) || accountPrefixes.some((prefix) => account_id.startsWith(prefix)),
        );
        const organizations = new Set(own.map((account) => account.organization_id).filter((id) => id != null));
        const members = accounts.filter(
            (account) => own.includes(account) || organizations.has(account.organization_id!),
        );
        for (const { account_id } of members) communityOf.set(account_id, community.id);
        return {
            ...community,
            logo: members.map((account) => account.primary_photo).find(isLastingLogo) ?? null,
            organizer_ids: members.map((account) => account.account_id),
        };
    });

    const events = dedupeEvents(rows).map((row): ApiEvent => {
        const { latitude, longitude } = row.location_details ?? {};
        return {
            id: String(row.id),
            slug: row.slug,
            name: row.name,
            url: `${SITE}/events/${row.slug || row.id}`,
            start_time: toManilaIso(row.start_time)!,
            end_time: toManilaIso(row.end_time),
            status: row.status === 'cancelled' ? 'cancelled' : 'published',
            format: row.format,
            is_free: row.is_free,
            location: row.location,
            city: row.city,
            // Some older rows hold them as text.
            coordinates: latitude && longitude ? { latitude: Number(latitude), longitude: Number(longitude) } : null,
            organizers: [...row.organizers]
                .sort((a, b) => a.position - b.position)
                .flatMap(({ accounts: account }) =>
                    account
                        ? [
                              {
                                  id: account.account_id,
                                  name: account.name,
                                  community_id: communityOf.get(account.account_id) ?? null,
                              },
                          ]
                        : [],
                ),
            sources: getSourceLinks(row as unknown as EventFromDB).map(({ source, url }) => ({ source, url })),
        };
    });

    return { generated_at: toManilaIso(now.toISOString())!, events, communities };
}

async function readDirectory(): Promise<Directory> {
    const readEvents = async () => {
        const rows: EventRow[] = [];
        for (;;) {
            const { data, error } = await supabase
                .from('events')
                .select(
                    'id,slug,name,start_time,end_time,status,format,is_free,location,city,location_details,primary_source_link_id,organizers:event_organizers(position,accounts(account_id,name)),source_links:event_source_links!event_source_links_event_id_fkey(id,source,url)',
                )
                .in('status', ['published', 'cancelled'])
                .order('start_time')
                .order('id')
                .range(rows.length, rows.length + DB_PAGE - 1);
            if (error) throw error;
            rows.push(...(data as unknown as EventRow[]));
            if (data.length < DB_PAGE) return rows;
        }
    };
    const [accounts, rows] = await Promise.all([
        supabase
            .from('accounts')
            .select('account_id,name,organization_id,primary_photo')
            .order('account_id')
            .limit(DB_PAGE),
        readEvents(),
    ]);
    if (accounts.error) throw accounts.error;
    return buildDirectory(accounts.data, rows);
}

/**
 * Everything the API can answer with, read from the database at most once per
 * FRESH_MS in each Cloudflare data centre. Every request is then filtered from
 * that copy, so a busy site, or odd query strings, can't load the database.
 */
async function getDirectory(locals: APIContext['locals']): Promise<Directory> {
    const { caches, ctx } = locals.runtime ?? {};
    if (!caches || !ctx || import.meta.env.DEV) return readDirectory();

    const cache = caches.default as unknown as Cache;
    // The build is in the key, so a new version never reads an older one's shape.
    const key = `${SITE}/api/v1/directory?build=${encodeURIComponent(__DATE__)}`;
    // A cache that fails must never take the API down with it.
    const copy: Directory | undefined = await cache
        .match(key)
        .then((response) => response?.json<Directory>())
        .catch(() => undefined);
    if (copy && Date.now() - Date.parse(copy.generated_at) < FRESH_MS) return copy;

    let directory: Directory;
    try {
        directory = await readDirectory();
    } catch (err) {
        if (!copy) throw err;
        console.error('Public API: sent an older copy,', err);
        return copy;
    }
    const stored = new Response(JSON.stringify(directory), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${KEEP_SECONDS}` },
    });
    ctx.waitUntil(cache.put(key, stored).catch((err: unknown) => console.error('API cache:', err)));
    return directory;
}

/** Over once it ends, or four hours after it starts when nobody gave an end. */
export function isOver(event: ApiEvent, now = Date.now()): boolean {
    const end = event.end_time ? Date.parse(event.end_time) : Date.parse(event.start_time) + 4 * 3_600_000;
    return end < now;
}

/** A community with what depends on the time. Events are stored soonest first. */
export function withActivity(community: StoredCommunity, events: ApiEvent[], now = Date.now()): ApiCommunity {
    const own = events.filter(({ organizers }) => organizers.some((host) => host.community_id === community.id));
    return {
        ...community,
        event_count: own.length,
        last_event_at: own.findLast((event) => Date.parse(event.start_time) <= now)?.start_time ?? null,
        next_event_at: own.find((event) => event.status !== 'cancelled' && !isOver(event, now))?.start_time ?? null,
    };
}

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Max-Age': '86400',
};

export function json(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        headers: {
            ...CORS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${ANSWER_SECONDS}`,
        },
    });
}

const STATUS: Record<ErrorCode, number> = {
    invalid_parameter: 400,
    not_found: 404,
    method_not_allowed: 405,
    unavailable: 503,
};

export function failure(code: ErrorCode, message: string, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify({ error: { code, message } }), {
        status: STATUS[code],
        headers: {
            ...CORS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...headers,
        },
    });
}

/**
 * For every method a route doesn't have: browsers ask with OPTIONS first, and
 * nothing here can be changed. Astro sends HEAD here too unless a route exports it.
 */
export const otherMethods = ({ request }: Pick<APIContext, 'request'>): Response =>
    request.method === 'OPTIONS'
        ? new Response(null, { status: 204, headers: CORS })
        : failure('method_not_allowed', 'This API is read-only. Use GET.', { Allow: 'GET, HEAD, OPTIONS' });

/** Answers with JSON that other sites may read, even when the database is down. */
export function endpoint(answer: (directory: Directory, context: APIContext) => Response) {
    return async (context: APIContext): Promise<Response> => {
        try {
            return answer(await getDirectory(context.locals), context);
        } catch (err) {
            console.error('Public API:', err);
            return failure('unavailable', 'Cebby could not read its events. Try again in a minute.', {
                'Retry-After': '60',
            });
        }
    };
}
