/**
 * The public API (/api/v1, documented at /developers). Other sites build on
 * these shapes: adding a field is fine, but renaming or removing one needs a v2.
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
import { supabase } from './supabase';

const SITE = 'https://www.getcebby.com';
const CACHE_SECONDS = 300;
/** Supabase returns at most this many rows for one query. */
const DB_PAGE = 1000;

export interface ApiEvent {
    id: string;
    slug: string | null;
    name: string;
    url: string;
    start_time: string;
    end_time: string | null;
    status: string;
    format: string;
    is_free: boolean | null;
    location: string | null;
    city: string | null;
    coordinates: { latitude: number; longitude: number } | null;
    organizers: { id: string; name: string; community_id: string | null }[];
    sources: { source: string; url: string | null }[];
}

export interface ApiCommunity {
    id: string;
    name: string;
    description: string | null;
    topics: string[];
    link: string | null;
    logo: string | null;
    organizer_ids: string[];
}

export interface Directory {
    generated_at: string;
    events: ApiEvent[];
    communities: ApiCommunity[];
}

export interface AccountRow {
    account_id: string;
    name: string;
    organization_id: number | null;
    primary_photo: string | null;
}

export type EventRow = Pick<EventFromDB, 'name' | 'start_time' | 'end_time' | 'slug' | 'status' | 'source_links'> & {
    id: number;
    format: string;
    is_free: boolean | null;
    location: string | null;
    city: string | null;
    location_details: { latitude?: number; longitude?: number } | null;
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
            status: row.status ?? 'published',
            format: row.format,
            is_free: row.is_free,
            location: row.location,
            city: row.city,
            coordinates: latitude != null && longitude != null ? { latitude, longitude } : null,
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
 * CACHE_SECONDS in each Cloudflare data centre. Every request is then filtered
 * from that copy, so a busy site, or odd query strings, can't load the database.
 */
export async function getDirectory(locals?: APIContext['locals']): Promise<Directory> {
    const { caches, ctx } = (locals as { runtime?: any } | undefined)?.runtime ?? {};
    if (!caches || import.meta.env.DEV) return readDirectory();

    const cache = caches.default as Cache;
    // The build is in the key, so a new version never reads an older one's shape.
    const key = `${SITE}/api/v1/directory?build=${encodeURIComponent(__DATE__)}`;
    const copy = await cache.match(key).catch(() => undefined);
    if (copy) return copy.json();

    const directory = await readDirectory();
    const stored = new Response(JSON.stringify(directory), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` },
    });
    // A cache that fails must never take the API down with it.
    ctx.waitUntil(cache.put(key, stored).catch((err: unknown) => console.error('API cache:', err)));
    return directory;
}

/** Over once it ends, or four hours after it starts when nobody gave an end. */
export function isOver(event: ApiEvent, now = Date.now()): boolean {
    const end = event.end_time ? Date.parse(event.end_time) : Date.parse(event.start_time) + 4 * 3_600_000;
    return end < now;
}

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': '*',
};

export function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...CORS,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': status === 200 ? `public, max-age=${CACHE_SECONDS}` : 'no-store',
        },
    });
}

export const preflight = () => new Response(null, { status: 204, headers: CORS });

/** Answers with JSON that other sites may read, even when the database is down. */
export function endpoint(answer: (directory: Directory, context: APIContext) => Response) {
    return async (context: APIContext): Promise<Response> => {
        try {
            return answer(await getDirectory(context.locals), context);
        } catch (err) {
            console.error('Public API:', err);
            return json({ error: 'Cebby could not read its events. Try again in a minute.' }, 503);
        }
    };
}
