/**
 * Keeps a rendered page in Cloudflare's cache, so most visits skip the
 * database. A Cache-Control header alone does nothing for pages our own
 * Function renders: Cloudflare runs the Function first on every visit.
 *
 * The Cache API has no stale-while-revalidate, so that part is done here: a
 * copy older than FRESH is still served, and a new one is made after the reply.
 * Each Cloudflare data centre keeps its own copy.
 */
export const FRESH_MS = 60_000;
export const STALE_MS = 300_000;

const RENDERED_AT = 'x-cebby-rendered-at';
const CACHE_CONTROL = 'x-cebby-cache-control';
/** Says how the page was served: hit, stale or miss. */
export const CACHE_STATUS = 'x-cebby-cache';

interface Options {
    cache: Pick<Cache, 'match' | 'put'>;
    key: string;
    render: () => Promise<Response>;
    waitUntil: (work: Promise<unknown>) => void;
    now?: () => number;
}

function withStatus(response: Response, status: 'hit' | 'stale' | 'miss') {
    const headers = new Headers(response.headers);
    const original = headers.get(CACHE_CONTROL);
    if (original) headers.set('Cache-Control', original);
    headers.delete(CACHE_CONTROL);
    headers.delete(RENDERED_AT);
    headers.set(CACHE_STATUS, status);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Only a good page that says it may be shared, and nothing meant for one visitor. */
function canStore(response: Response) {
    const control = response.headers.get('Cache-Control') ?? '';
    return (
        response.status === 200 &&
        /\bs-maxage=/.test(control) &&
        !/\b(no-store|private)\b/.test(control) &&
        !response.headers.has('Set-Cookie')
    );
}

export async function cachedPage({ cache, key, render, waitUntil, now = Date.now }: Options): Promise<Response> {
    const store = async (response: Response) => {
        const headers = new Headers(response.headers);
        headers.set(CACHE_CONTROL, headers.get('Cache-Control')!);
        headers.set('Cache-Control', `public, max-age=${(FRESH_MS + STALE_MS) / 1000}`);
        headers.set(RENDERED_AT, String(now()));
        await cache.put(key, new Response(response.body, { status: 200, headers }));
    };
    // A cache that fails must never take the page down with it.
    const quietly = (work: Promise<unknown>) => waitUntil(work.catch((err) => console.error('Page cache:', err)));

    const copy = await cache.match(key).catch(() => undefined);
    const age = copy ? now() - Number(copy.headers.get(RENDERED_AT)) : Infinity;

    if (copy && age < FRESH_MS) return withStatus(copy, 'hit');
    if (copy && age < FRESH_MS + STALE_MS) {
        // A failed render is dropped, and the copy stays until it expires.
        quietly(render().then((response) => (canStore(response) ? store(response) : response.body?.cancel())));
        return withStatus(copy, 'stale');
    }

    const response = await render();
    if (canStore(response)) quietly(store(response.clone()));
    return withStatus(response, 'miss');
}
