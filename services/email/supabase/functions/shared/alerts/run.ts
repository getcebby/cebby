/** One run of the sender: claim a few, send each, say what happened, until nothing is left or time is up. */
import type { Email, Outcome } from './resend.ts';
import { confirmationEmail, type Content, digestEmail, type DigestEvent } from './templates.ts';

export interface RunDeps {
    /** Calls a database function; throws when it fails. */
    rpc: (name: string, args?: Record<string, unknown>) => Promise<any>;
    send: (email: Email) => Promise<Outcome>;
    siteUrl: string;
    /** The one-click unsubscribe endpoint that mail apps call. */
    unsubscribeUrl: string;
    /** pg_net waits 60 seconds. A run stops claiming well before. */
    budgetMs?: number;
    now?: () => number;
    pause?: (ms: number) => Promise<void>;
}

export type Action = 'confirmations' | 'digests' | 'last_minute';
export type RunResult = { sent: number; deferred: number; uncertain: number; failed: number; stopped?: string };

const BATCH = 10;
/** Resend allows 10 requests a second for the whole team. */
const GAP_MS = 150;

interface Job {
    ref: string;
    to: string;
    content: Content;
    headers?: Record<string, string>;
}

async function claim(action: Action, deps: RunDeps): Promise<Job[]> {
    if (action === 'confirmations') {
        const rows = (await deps.rpc('event_alert_claim_confirmations', { p_limit: BATCH })) as
            | { token_id: string; email: string; topics: string[]; token: string; last_minute: boolean; all_events: boolean }[]
            | null;
        return (rows ?? []).map((row) => ({
            ref: row.token_id,
            to: row.email,
            content: confirmationEmail({
                token: row.token,
                topics: row.topics,
                allEvents: row.all_events,
                lastMinute: row.last_minute,
                siteUrl: deps.siteUrl,
            }),
        }));
    }
    const rows = (await deps.rpc('event_alert_claim_digests', {
        p_limit: BATCH,
        p_kind: action === 'last_minute' ? 'last_minute' : 'weekly',
    })) as
        | {
            digest_id: string; email: string; week_start: string; events: DigestEvent[];
            manage_token: string; unsubscribe_token: string;
        }[]
        | null;
    return (rows ?? []).map((row) => ({
        ref: row.digest_id,
        to: row.email,
        content: digestEmail({
            events: row.events,
            lastMinute: action === 'last_minute',
            weekStart: row.week_start,
            manageToken: row.manage_token,
            unsubscribeToken: row.unsubscribe_token,
            siteUrl: deps.siteUrl,
        }),
        headers: {
            'List-Unsubscribe': `<${deps.unsubscribeUrl}?token=${row.unsubscribe_token}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
    }));
}

export async function runEventAlerts(action: Action, deps: RunDeps): Promise<RunResult> {
    const now = deps.now ?? Date.now;
    const pause = deps.pause ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    const deadline = now() + (deps.budgetMs ?? 30_000);
    const finish = action === 'confirmations' ? 'event_alert_finish_confirmation' : 'event_alert_finish_digest';
    const id = action === 'confirmations' ? 'p_token_id' : 'p_digest_id';
    const result: RunResult = { sent: 0, deferred: 0, uncertain: 0, failed: 0 };

    while (now() < deadline && !result.stopped) {
        const jobs = await claim(action, deps);
        if (jobs.length === 0) break;
        // After a refusal that would hit every email, or out of time, the rest go back unsent.
        let stop: { error: string; waitMinutes: number } | null = null;
        for (const job of jobs) {
            if (!stop && now() >= deadline) stop = { error: 'out of time', waitMinutes: 0 };
            // An event's approval may have ended since it was claimed. The database has already put it back.
            if (!stop && action !== 'confirmations' && (await deps.rpc('event_alert_may_send', { p_digest_id: job.ref })) !== true) continue;
            const outcome: Outcome = stop
                ? { outcome: 'deferred', ...stop, stop: true }
                : await deps.send({ to: job.to, ref: job.ref, headers: job.headers, ...job.content });
            if (outcome.outcome === 'deferred') stop ??= outcome;
            result[outcome.outcome]++;
            await deps.rpc(finish, {
                [id]: job.ref,
                p_outcome: outcome.outcome,
                p_provider_id: outcome.outcome === 'sent' ? outcome.providerId : null,
                p_error: outcome.outcome === 'sent' ? null : outcome.error,
                p_wait: outcome.outcome === 'deferred' ? `${outcome.waitMinutes} minutes` : '5 minutes',
            });
            if (!stop) await pause(GAP_MS);
        }
        if (stop) result.stopped = stop.error;
    }
    return result;
}
