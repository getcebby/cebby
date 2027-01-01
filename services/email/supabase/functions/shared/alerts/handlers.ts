/** The three endpoints' request handling, apart from their entrypoints so tests can call it. */
import { type Email, type Outcome, sendWithResend } from './resend.ts';
import { runEventAlerts } from './run.ts';
import { isFromResend, readReport } from './webhook.ts';

export interface HandlerDeps {
    rpc: (name: string, args?: Record<string, unknown>) => Promise<any>;
    env: (name: string) => string | undefined;
    /** event_alert_settings.function_key */
    functionKey: () => Promise<string>;
    fetch?: typeof fetch;
}

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

async function sameSecret(a: string, b: string): Promise<boolean> {
    // Hashed first, so the comparison takes the same time whatever was sent.
    const [x, y] = await Promise.all(
        [a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))),
    );
    return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
}

const siteUrl = (deps: HandlerDeps) => (deps.env('BASE_URL') || 'https://www.getcebby.com').replace(/\/$/, '');

/** pg_cron calls this. The public anon key gets past Supabase's own check, so there is a second key. */
export async function handleRun(req: Request, deps: HandlerDeps): Promise<Response> {
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const given = req.headers.get('x-event-alerts-key');
    if (!given || !(await sameSecret(given, await deps.functionKey()))) return json({ error: 'Not allowed' }, 401);

    const body = await req.json().catch(() => null);
    const action = body?.action;
    if (action === 'dry_run') return json({ sent: 0, dry_run: await deps.rpc('event_alert_metrics') });
    if (action !== 'confirmations' && action !== 'digests' && action !== 'last_minute') return json({ error: 'Unknown action' }, 400);

    // Before anything is claimed: without a key, nothing may look sent.
    const apiKey = deps.env('RESEND_API_KEY');
    if (!apiKey) {
        console.error('[event-alerts] RESEND_API_KEY is not set, so nothing was sent');
        return json({ error: 'RESEND_API_KEY is not set' }, 500);
    }
    const send = (email: Email): Promise<Outcome> =>
        sendWithResend(email, {
            apiKey,
            from: deps.env('ALERTS_FROM_EMAIL') || 'Cebby <no-reply@getcebby.com>',
            replyTo: deps.env('ALERTS_REPLY_TO') || undefined,
            fetch: deps.fetch,
        });
    const result = await runEventAlerts(action, {
        rpc: deps.rpc,
        send,
        siteUrl: siteUrl(deps),
        unsubscribeUrl: `${deps.env('SUPABASE_URL')}/functions/v1/event-alerts-unsubscribe`,
    });
    // Counts only. Never log an address.
    console.log(`[event-alerts] ${action}`, JSON.stringify(result));
    return json(result, result.stopped && result.stopped !== 'out of time' ? 502 : 200);
}

export async function handleWebhook(req: Request, deps: HandlerDeps): Promise<Response> {
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const secret = deps.env('RESEND_WEBHOOK_SECRET');
    if (!secret) return json({ error: 'RESEND_WEBHOOK_SECRET is not set' }, 500);
    const body = await req.text();
    if (!(await isFromResend(req.headers, body, secret))) return json({ error: 'Bad signature' }, 401);

    const report = readReport(JSON.parse(body));
    if (!report) return json({ ignored: true });
    const result = await deps.rpc('event_alert_provider_report', {
        p_kind: report.kind,
        p_ref: report.ref,
        p_provider_id: report.providerId,
    });
    return json({ result });
}

/**
 * The List-Unsubscribe address (RFC 8058). Mail apps POST here when someone presses their own
 * Unsubscribe button. It isn't on the site because Astro refuses form posts from other origins.
 * A GET changes nothing, since link scanners follow every address: it goes to the page with the button.
 */
export async function handleUnsubscribe(req: Request, deps: HandlerDeps): Promise<Response> {
    const token = new URL(req.url).searchParams.get('token') ?? '';
    const known = /^[0-9a-f]{64}$/.test(token);
    if (req.method === 'GET' || req.method === 'HEAD') {
        return new Response(null, {
            status: 303,
            headers: { Location: `${siteUrl(deps)}/alerts/unsubscribe${known ? `#${token}` : ''}` },
        });
    }
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    // A token that is gone belongs to someone already off the list.
    if (known) await deps.rpc('event_alert_unsubscribe', { p_token: token });
    return json({ ok: true });
}
