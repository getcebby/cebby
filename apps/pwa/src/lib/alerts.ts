/**
 * The weekly email, on the server. Rules and limits live in the database functions
 * (services/core/supabase/migrations/20261224040000_event_alerts.sql and later ones); this passes requests on.
 */
import { createClient } from '@supabase/supabase-js';
import { PUBLIC_SUPABASE_URL } from 'astro:env/client';
import { SUPABASE_SERVICE_ROLE_KEY } from 'astro:env/server';
import { readCappedBody, visitorKey } from './feedback-guard';

/** What people agree to when they sign up. Change it when the form's wording or the privacy page's changes. */
export const CONSENT_VERSION = '2027-01-01';

export interface Topic {
    id: number;
    name: string;
}
export interface SignupState {
    mode: 'off' | 'test' | 'live';
    topics: Topic[];
}

// The event_alert_* functions aren't in the generated Database types yet.
let client: any;
async function rpc(name: string, args?: Record<string, unknown>): Promise<any> {
    client ??= createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(`${name}: ${error.message}`);
    return data;
}

/** Off when anything goes wrong, so a page never fails or shows a form that can't work. */
export async function signupState(): Promise<SignupState> {
    try {
        const state = await rpc('event_alert_signup_state');
        if (state?.topics?.length) return state;
    } catch (error) {
        console.error('Email sign-up is unavailable:', error instanceof Error ? error.message : error);
    }
    return { mode: 'off', topics: [] };
}

export function reply(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
}

/** Room for the longest address and every topic. */
const MAX_BODY_BYTES = 4000;

/**
 * Null unless it is a small JSON object. Another site's page can't send JSON here without
 * the browser asking first, which is what keeps it from acting for a visitor.
 */
async function readJson(request: Request): Promise<Record<string, unknown> | null> {
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return null;
    const text = await readCappedBody(request, MAX_BODY_BYTES);
    if (text === null) return null;
    try {
        const body = JSON.parse(text);
        return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
    } catch {
        return null;
    }
}

const topicIds = (value: unknown): number[] =>
    Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, 50) : [];
const tokenOf = (value: unknown): string | null =>
    typeof value === 'string' && /^[0-9a-f]{64}$/.test(value) ? value : null;

type Handler = (body: Record<string, unknown>, request: Request) => Promise<Response>;

/** A POST route: reads the JSON, and answers a failure without saying why. */
export function alertRoute(handler: Handler) {
    return async ({ request }: { request: Request }): Promise<Response> => {
        try {
            const body = await readJson(request);
            if (!body) return reply({ state: 'invalid' }, 400);
            return await handler(body, request);
        } catch (error) {
            console.error('Email alerts request failed:', error instanceof Error ? error.message : error);
            return reply({ state: 'error' }, 500);
        }
    };
}

export const subscribe: Handler = async (body, request) => {
    // People don't see this field. Bots fill it in, and get the usual answer.
    if (body.website) return reply({ state: 'ok' });
    if (typeof body.email !== 'string' || body.email.length > 300) return reply({ state: 'invalid' }, 400);
    const ip = request.headers.get('cf-connecting-ip');
    const state = await rpc('event_alert_subscribe', {
        p_email: body.email,
        p_tag_ids: topicIds(body.topics),
        p_ip: ip ? visitorKey(ip) : null,
        p_consent_version: CONSENT_VERSION,
        p_last_minute: body.lastMinute === true,
        p_all_events: body.allEvents === true,
    });
    const status: Record<string, number> = { ok: 200, invalid: 400, slow_down: 429, busy: 503, closed: 503 };
    return reply({ state }, status[state] ?? 500);
};

/** Routes that act on the link from an email. */
export function withToken(name: string, args: (body: Record<string, unknown>) => Record<string, unknown> = () => ({})): Handler {
    return async (body) => {
        const token = tokenOf(body.token);
        if (!token) return reply({ state: 'unknown' });
        return reply(await rpc(name, { p_token: token, ...args(body) }));
    };
}

export const setTopics = withToken('event_alert_set_topics', (body) => ({
    p_tag_ids: topicIds(body.topics),
    // Null leaves the choice as it is.
    p_last_minute: typeof body.lastMinute === 'boolean' ? body.lastMinute : null,
    p_all_events: body.allEvents === true,
}));
export const confirm = withToken('event_alert_confirm');
export const unsubscribe = withToken('event_alert_unsubscribe');
export const lookUp = withToken('event_alert_link', (body) => ({ p_purpose: String(body.purpose) }));
