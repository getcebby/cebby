/**
 * Checks for POST /api/feedback before anything is sent to Notion. The form is
 * open to everyone, so these keep it to people using the form on Cebby, at a
 * human pace. None of it needs an account, a key or a dashboard setting.
 *
 * - Same origin only, and JSON only. The form posts JSON with fetch from the
 *   page, so a browser always sends a matching Origin header.
 * - A body cap well above the longest message the route keeps.
 * - A hidden field that people never see or fill in. A request that fills it
 *   gets the usual "thanks" and is dropped.
 * - A throttle per visitor and one for everyone, counted in Cloudflare's Cache
 *   API. Each Cloudflare data centre counts on its own, and two requests at the
 *   same moment can both pass, so the limits are approximate. Without a cache
 *   (local dev) the throttle is skipped rather than blocking the form.
 */

export const MAX_BODY_BYTES = 32 * 1024;
export const HONEYPOT_FIELD = 'feedback_ref';
export const WINDOW_SECONDS = 10 * 60;
/** Per visitor (IP address) in each 10-minute window. */
export const PER_VISITOR_LIMIT = 5;
/** For everyone together, per data centre, in each 10-minute window. */
export const OVERALL_LIMIT = 60;

type CacheLike = Pick<Cache, 'match' | 'put'>;

export interface GuardOptions {
    /** caches.default on Cloudflare; undefined in local dev. */
    cache?: CacheLike;
    /** The visitor's IP address (Cloudflare's CF-Connecting-IP), when known. */
    clientIp?: string | null;
    now?: number;
}

export type GuardResult =
    | { ok: true; payload: Record<string, unknown> }
    | { ok: false; response: Response };

const json = (body: unknown, status: number, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
    });

const reject = (status: number, error: string, headers?: Record<string, string>): GuardResult => ({
    ok: false,
    response: json({ error }, status, headers),
});

function isSameOrigin(request: Request): boolean {
    const origin = request.headers.get('origin');
    if (!origin) return false;
    try {
        return new URL(origin).origin === new URL(request.url).origin;
    } catch {
        return false;
    }
}

/** The body as text, or null when it is over the cap. */
export async function readCappedBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<string | null> {
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > maxBytes) return null;
    if (!request.body) return '';
    // Stop reading as soon as the cap is passed, whatever Content-Length said.
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            return null;
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
}

/**
 * Who counts as one visitor: a whole IPv4 address, or an IPv6 /64, the block one
 * home or phone network usually gets, so changing addresses within it doesn't
 * reset the count.
 */
export function visitorKey(ip: string): string {
    const address = ip.trim().toLowerCase();
    if (!address.includes(':')) return address;
    const [head, tail = ''] = address.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const groups = address.includes('::')
        ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
        : left;
    return groups.slice(0, 4).map((g) => g.padStart(4, '0')).join(':') + '::/64';
}

async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Counts one request against a fixed 10-minute window and says whether it is
 * still within the limit. The key is a URL on the site's own origin, which the
 * Cache API needs; no page lives there.
 */
async function withinLimit(cache: CacheLike, key: string, limit: number): Promise<boolean> {
    const hit = await cache.match(key);
    const count = hit ? Number(await hit.text()) || 0 : 0;
    if (count >= limit) return false;
    await cache.put(
        key,
        new Response(String(count + 1), { headers: { 'Cache-Control': `max-age=${WINDOW_SECONDS}` } }),
    );
    return true;
}

export async function guardFeedbackRequest(request: Request, options: GuardOptions = {}): Promise<GuardResult> {
    if (!isSameOrigin(request)) return reject(403, 'Feedback can only be sent from the Cebby site');

    const contentType = request.headers.get('content-type') ?? '';
    if (!/^application\/json\b/i.test(contentType)) return reject(415, 'Send feedback as JSON');

    const body = await readCappedBody(request);
    if (body === null) return reject(413, 'That message is too long');

    let payload: unknown;
    try {
        payload = JSON.parse(body);
    } catch {
        return reject(400, 'Invalid JSON');
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return reject(400, 'Invalid feedback');
    const fields = payload as Record<string, unknown>;

    // Looks like it worked, so nothing tells an automated sender what tripped.
    const trap = fields[HONEYPOT_FIELD];
    if (typeof trap === 'string' && trap.trim() !== '') return { ok: false, response: json({ success: true }, 200) };

    // Only a message the route would keep counts against the limits.
    const message = fields.message;
    if (typeof message !== 'string' || message.trim() === '') return reject(400, 'Message is required');

    if (options.cache) {
        const origin = new URL(request.url).origin;
        const bucket = Math.floor((options.now ?? Date.now()) / (WINDOW_SECONDS * 1000));
        const retry = { 'Retry-After': String(WINDOW_SECONDS) };
        try {
            if (options.clientIp) {
                const visitor = await sha256Hex(visitorKey(options.clientIp));
                const key = `${origin}/__feedback-throttle/visitor/${visitor}/${bucket}`;
                if (!(await withinLimit(options.cache, key, PER_VISITOR_LIMIT))) {
                    return reject(429, 'Too many messages. Try again in a few minutes.', retry);
                }
            }
            const overall = `${origin}/__feedback-throttle/all/${bucket}`;
            if (!(await withinLimit(options.cache, overall, OVERALL_LIMIT))) {
                return reject(429, 'Too many messages. Try again in a few minutes.', retry);
            }
        } catch (error) {
            // A cache failure shouldn't take the form down with it.
            console.warn('[feedback] throttle unavailable:', error);
        }
    }

    return { ok: true, payload: fields };
}
