/** Sends through Resend's HTTP API. The only file that knows which provider it is, with webhook.ts. */

export interface Email {
    to: string;
    subject: string;
    html: string;
    text: string;
    headers?: Record<string, string>;
    /** The digest's or confirmation's id. It comes back in the webhook, and makes a retry the same send. */
    ref: string;
}

/**
 * What happened, in the words of public.event_alert_finish_*:
 * sent, deferred (refused for now, surely not sent), uncertain (no clear answer), failed (refused for good).
 */
export type Outcome =
    | { outcome: 'sent'; providerId: string }
    | { outcome: 'deferred'; error: string; waitMinutes: number; stop: true }
    | { outcome: 'uncertain'; error: string }
    | { outcome: 'failed'; error: string };

export interface ResendConfig {
    apiKey: string;
    from: string;
    replyTo?: string;
    fetch?: typeof fetch;
    timeoutMs?: number;
}

export async function sendWithResend(email: Email, config: ResendConfig): Promise<Outcome> {
    let response: Response;
    let body: { id?: unknown; name?: unknown; message?: unknown } = {};
    try {
        response = await (config.fetch ?? fetch)('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${config.apiKey}`,
                'Content-Type': 'application/json',
                // Resend keeps this for 24 hours and won't send the same key twice.
                'Idempotency-Key': `event-alert/${email.ref}`,
            },
            body: JSON.stringify({
                from: config.from,
                to: [email.to],
                ...(config.replyTo ? { reply_to: config.replyTo } : {}),
                subject: email.subject,
                html: email.html,
                text: email.text,
                headers: email.headers,
                tags: [{ name: 'event_alert', value: email.ref }],
            }),
            signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
        });
    } catch (error) {
        // It may have arrived before the connection broke.
        return { outcome: 'uncertain', error: error instanceof Error ? error.name : 'network error' };
    }
    try {
        body = await response.json();
    } catch {
        // Handled below: a success without an id isn't one we can vouch for.
    }

    if (response.ok) {
        return typeof body?.id === 'string' && body.id
            ? { outcome: 'sent', providerId: body.id }
            : { outcome: 'uncertain', error: 'accepted without an id' };
    }
    // The provider's message can repeat the address, so only its error name is kept.
    const error = `${response.status} ${typeof body?.name === 'string' ? body.name : 'unknown'}`;
    if (response.status === 429) {
        return { outcome: 'deferred', error, waitMinutes: /quota/.test(error) ? 60 : 5, stop: true };
    }
    // A bad key or an unverified domain fails every email the same way.
    if (response.status === 401 || response.status === 403) {
        return { outcome: 'deferred', error, waitMinutes: 15, stop: true };
    }
    if (response.status >= 500 || response.status === 409 || response.status === 408) {
        return { outcome: 'uncertain', error };
    }
    return { outcome: 'failed', error };
}
