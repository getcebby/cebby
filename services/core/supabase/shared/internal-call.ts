// Which callers may run the import functions (the *-scraper, retrieve-and-sync-*
// and cron-sync-* Edge Functions) and search sync.
//
// The functions gateway accepts any valid project JWT, the public anon key
// included, and pg_cron's bearer is that key. So the gateway alone doesn't say
// who is calling. Internal callers also send INTERNAL_KEY_HEADER with the value
// of app_secrets.internal_fn_key: pg_cron (private.internal_fn_headers()), the
// admin app, the cron-sync-* functions and the scripts. app_secrets is readable
// by service_role and postgres only. The key also sits in pg_net's request queue
// (net.http_request_queue) for the seconds before each request is sent; the API
// roles can't reach the net schema, but database logins that can read pg_net's
// tables can (ARCHITECTURE.md, "Known gap"). Rotate it if one of those leaks.
//
// Rollout: migration 20261224037000 creates the key. Until it has run there is
// no key to check against, so calls are let through as before and logged; this
// keeps imports working whichever of the functions and the migration deploys
// first. Once the key exists every call must carry it, and the database refuses
// to delete it, so there is no way back to the open state. If the key can't be
// read, calls are refused.
//
// This file has no database or network access, so it can be tested on its own;
// internal-call-db.ts binds it to the service-role client.

export const INTERNAL_KEY_HEADER = 'x-cebby-internal-key';
export const INTERNAL_KEY_NAME = 'internal_fn_key';

/** Reads the key. Resolves null when it isn't set yet; throws when it can't be read. */
export type InternalKeyLookup = () => Promise<string | null>;

const CACHE_MS = 60_000;

function json(body: unknown, status: number): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Compares in time that depends only on the lengths of the digests, which are fixed. */
async function sameSecret(a: string, b: string): Promise<boolean> {
    const enc = new TextEncoder();
    const [da, db] = await Promise.all([
        crypto.subtle.digest('SHA-256', enc.encode(a)),
        crypto.subtle.digest('SHA-256', enc.encode(b)),
    ]);
    const x = new Uint8Array(da);
    const y = new Uint8Array(db);
    let diff = 0;
    for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
    return diff === 0;
}

/**
 * Caches the key for a minute per function instance, so a burst of calls is one
 * database read. A changed key reaches every instance within that minute. Only
 * successful reads are cached.
 */
export function cachedKeyLookup(lookup: InternalKeyLookup, now: () => number = Date.now): InternalKeyLookup {
    let cached: { value: string | null; at: number } | null = null;
    return async () => {
        if (cached && now() - cached.at < CACHE_MS) return cached.value;
        const value = await lookup();
        cached = { value, at: now() };
        return value;
    };
}

/**
 * Null when the request may go on, otherwise the response to send. Call it
 * before reading the body or doing anything else.
 */
export async function refuseUnlessInternal(
    req: Request,
    lookup: InternalKeyLookup,
    fnName: string,
): Promise<Response | null> {
    let expected: string | null;
    try {
        expected = await lookup();
    } catch (err) {
        console.error(`[${fnName}] refusing call: internal key unreadable:`, err instanceof Error ? err.message : err);
        return json({ error: 'Temporarily unavailable' }, 503);
    }

    if (expected === null) {
        console.warn(`[${fnName}] app_secrets.${INTERNAL_KEY_NAME} is not set yet; allowing the call (rollout)`);
        return null;
    }

    const given = req.headers.get(INTERNAL_KEY_HEADER);
    if (!given || !expected || !(await sameSecret(given, expected))) {
        return json({ error: 'Unauthorized' }, 401);
    }
    return null;
}

/** Headers for calling another import function from code that can read the key. */
export function internalCallHeaders(bearer: string, key: string | null): Record<string, string> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
    };
    if (key) headers[INTERNAL_KEY_HEADER] = key;
    return headers;
}
