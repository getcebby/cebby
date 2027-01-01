import { describe, it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import {
    handleRun, handleUnsubscribe, handleWebhook, type HandlerDeps,
} from '../supabase/functions/shared/alerts/handlers.ts';
import { sendWithResend } from '../supabase/functions/shared/alerts/resend.ts';
import { runEventAlerts } from '../supabase/functions/shared/alerts/run.ts';
import {
    confirmationEmail, digestEmail, type DigestEvent, whenLine,
} from '../supabase/functions/shared/alerts/templates.ts';
import { isFromResend, readReport } from '../supabase/functions/shared/alerts/webhook.ts';

const REF = '7b1c1f0e-8f3b-4a52-9a52-0d8a1e4c9b11';
const TOKEN = 'a'.repeat(64);
const email = { to: 'ana@example.com', subject: 's', html: 'h', text: 't', ref: REF };

const event: DigestEvent = {
    id: 1, name: 'Cebu AI Night', slug: 'cebu-ai-night', start_time: '2027-01-09T10:00:00Z', end_time: '2027-01-09T13:00:00Z',
    format: 'in_person', source: 'luma', source_url: 'https://luma.com/ai', place: 'IT Park', hosts: ['GDG Cebu', 'PizzaPy'],
    topics: ['AI & Machine Learning'],
};
const digest = (events: DigestEvent[]) =>
    digestEmail({ events, weekStart: '2027-01-04', manageToken: 'm', unsubscribeToken: 'u', siteUrl: 'https://www.getcebby.com' });

const reply = (status: number, body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('sending through Resend', () => {
    const send = (fetch: any) => sendWithResend(email, { apiKey: 'k', from: 'Cebby <a@b.c>', fetch });

    it('is sent only with an id from Resend', async () => {
        expect(await send(reply(200, { id: 'r1' }))).toEqual({ outcome: 'sent', providerId: 'r1' });
        expect((await send(reply(200, {}))).outcome).toBe('uncertain');
    });
    it('uses the same key for every try, and tags the email so the webhook can find it', async () => {
        let request: any;
        await send((_url: string, init: any) => {
            request = init;
            return reply(200, { id: 'r1' })();
        });
        expect(request.headers['Idempotency-Key']).toBe(`event-alert/${REF}`);
        expect(JSON.parse(request.body).tags).toEqual([{ name: 'event_alert', value: REF }]);
    });
    it('treats a broken connection, a server error and a key clash as uncertain', async () => {
        expect((await send(() => Promise.reject(new TypeError('reset')))).outcome).toBe('uncertain');
        expect((await send(reply(500, {}))).outcome).toBe('uncertain');
        expect((await send(reply(409, { name: 'concurrent_idempotent_requests' }))).outcome).toBe('uncertain');
    });
    it('waits when the quota is spent or the key is bad, and gives up on a refused address', async () => {
        expect(await send(reply(429, { name: 'daily_quota_exceeded' }))).toMatchObject({ outcome: 'deferred', waitMinutes: 60 });
        expect((await send(reply(403, { name: 'validation_error' }))).outcome).toBe('deferred');
        expect((await send(reply(422, { name: 'validation_error' }))).outcome).toBe('failed');
    });
    it('never repeats the address in an error', async () => {
        const result = await send(reply(422, { name: 'validation_error', message: 'ana@example.com is invalid' }));
        expect(JSON.stringify(result)).not.toContain('ana@');
    });
});

describe('a run', () => {
    const row = (n: number) => ({ token_id: `id-${n}`, email: `v${n}@example.com`, topics: ['Web3'], token: `t${n}` });
    function deps(batches: any[][], send: any) {
        const finished: any[] = [];
        return {
            finished,
            deps: {
                rpc: (name: string, args: any) => {
                    if (name.includes('claim')) return Promise.resolve(batches.shift() ?? []);
                    if (name === 'event_alert_may_send') return Promise.resolve(true);
                    finished.push(args);
                    return Promise.resolve(null);
                },
                send, siteUrl: 'https://x.test', unsubscribeUrl: 'https://fn.test/u', pause: () => Promise.resolve(),
            },
        };
    }

    it('keeps going until nothing is left, and reports each email', async () => {
        const t = deps([[row(1), row(2)], [row(3)]], () => Promise.resolve({ outcome: 'sent', providerId: 'p' }));
        expect(await runEventAlerts('confirmations', t.deps)).toMatchObject({ sent: 3 });
        expect(t.finished.map((f) => [f.p_token_id, f.p_outcome])).toEqual([['id-1', 'sent'], ['id-2', 'sent'], ['id-3', 'sent']]);
    });
    it('puts the rest back unsent after a refusal that would hit them all', async () => {
        let calls = 0;
        const t = deps([[row(1), row(2), row(3)], [row(4)]], () => {
            calls++;
            return Promise.resolve({ outcome: 'deferred', error: '429 daily_quota_exceeded', waitMinutes: 60, stop: true });
        });
        const result = await runEventAlerts('confirmations', t.deps);
        expect(calls).toBe(1);
        expect(result).toMatchObject({ sent: 0, deferred: 3, stopped: '429 daily_quota_exceeded' });
        expect(t.finished.every((f) => f.p_outcome === 'deferred' && f.p_wait === '60 minutes')).toBe(true);
    });
    it('carries on after one bad address', async () => {
        const t = deps([[row(1), row(2)]], ({ ref }: any) =>
            Promise.resolve(ref === 'id-1' ? { outcome: 'failed', error: '422' } : { outcome: 'sent', providerId: 'p' }));
        expect(await runEventAlerts('confirmations', t.deps)).toMatchObject({ sent: 1, failed: 1 });
    });
    it('puts back what it has no time for', async () => {
        let clock = 0;
        const t = deps([[row(1), row(2)]], () => {
            clock += 40_000;
            return Promise.resolve({ outcome: 'sent', providerId: 'p' });
        });
        expect(await runEventAlerts('confirmations', { ...t.deps, now: () => clock })).toMatchObject({ sent: 1, deferred: 1 });
    });
    it('claims and reports last-minute emails as their own kind', async () => {
        const calls: any[] = [];
        const batch = [[{ digest_id: REF, email: 'a@b.c', week_start: '2027-01-07', events: [event], manage_token: 'm', unsubscribe_token: 'u' }]];
        const result = await runEventAlerts('last_minute', {
            rpc: (name: string, args: any) => {
                calls.push([name, args.p_kind ?? args.p_digest_id]);
                return Promise.resolve(name.includes('claim') ? batch.shift() ?? [] : name === 'event_alert_may_send' ? true : null);
            },
            send: () => Promise.resolve({ outcome: 'sent', providerId: 'p' }),
            siteUrl: 'https://x.test', unsubscribeUrl: 'https://fn.test/u', pause: () => Promise.resolve(),
        });
        expect(result).toMatchObject({ sent: 1 });
        expect(calls).toEqual([
            ['event_alert_claim_digests', 'last_minute'], ['event_alert_may_send', REF], ['event_alert_finish_digest', REF], ['event_alert_claim_digests', 'last_minute'],
        ]);
    });
    it('asks the database right before each digest, and leaves out what it refuses', async () => {
        const row = (n: number) => ({ digest_id: `d${n}`, email: `v${n}@example.com`, week_start: '2027-01-04', events: [event], manage_token: 'm', unsubscribe_token: 'u' });
        for (const answer of [false, null]) {
            const steps: string[] = [];
            const batches = [[row(1), row(2)]];
            const result = await runEventAlerts('digests', {
                rpc: (name: string, args: any) => {
                    if (name.includes('claim')) return Promise.resolve(batches.shift() ?? []);
                    steps.push(`${name.replace('event_alert_', '')} ${args.p_digest_id}`);
                    return Promise.resolve(args.p_digest_id === 'd1' ? answer : true);
                },
                send: ({ ref }: any) => {
                    steps.push(`send ${ref}`);
                    return Promise.resolve({ outcome: 'sent', providerId: 'p' });
                },
                siteUrl: 'https://x.test', unsubscribeUrl: 'https://fn.test/u', pause: () => Promise.resolve(),
            });
            expect(steps).toEqual(['may_send d1', 'may_send d2', 'send d2', 'finish_digest d2']);
            expect(result).toMatchObject({ sent: 1, failed: 0 });
        }
    });
    it('gives mail apps a one-click unsubscribe', async () => {
        let sent: any;
        const t = deps(
            [[{ digest_id: REF, email: 'a@b.c', week_start: '2027-01-04', events: [event], manage_token: 'm', unsubscribe_token: 'u' }]],
            (mail: any) => {
                sent = mail;
                return Promise.resolve({ outcome: 'sent', providerId: 'p' });
            },
        );
        await runEventAlerts('digests', t.deps);
        expect(sent.headers).toEqual({
            'List-Unsubscribe': '<https://fn.test/u?token=u>',
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        });
    });
});

describe('the emails', () => {
    it('shows Manila time, whatever the server is set to', () => {
        expect(whenLine('2027-01-09T10:00:00Z', '2027-01-09T13:00:00Z', '2027-01-04')).toBe('Sat, Jan 9, 6:00 PM to 9:00 PM');
        // 5 PM UTC is already the next day in Manila.
        expect(whenLine('2027-01-09T17:00:00Z', null, '2027-01-04')).toBe('Sun, Jan 10, 1:00 AM');
        expect(whenLine('2027-01-09T01:00:00Z', '2027-01-10T09:00:00Z', '2027-01-04')).toBe('Sat, Jan 9, 9:00 AM to Sun, Jan 10, 5:00 PM');
        expect(whenLine('2027-01-02T01:00:00Z', null, '2026-12-28')).toBe('Sat, Jan 2, 2027, 9:00 AM');
    });
    it('has what helps someone decide, in both parts', () => {
        const { html, text, subject } = digest([event]);
        for (const part of [html.replaceAll('&amp;', '&'), text]) {
            for (const want of ['Cebu AI Night', 'Sat, Jan 9, 6:00 PM', 'PHT', 'IT Park', 'GDG Cebu and PizzaPy', 'AI & Machine Learning',
                '/events/cebu-ai-night', '/alerts/manage#m', '/alerts/unsubscribe#u']) {
                expect(part).toContain(want);
            }
        }
        expect(subject).toBe('New: Cebu AI Night');
    });
    it('has one link for each event, and says nothing about a missing topic in the weekly email', () => {
        const { html } = digest([{ ...event, topics: [] }]);
        expect(html.match(/\/events\/cebu-ai-night/g)).toHaveLength(1);
        expect(html).toContain('PizzaPy · via\u00a0Luma</p>');
    });
    it('has one picture, which says cebby when a mail app blocks it', () => {
        const { html } = digest([event]);
        expect(html.match(/<img[^>]*>/g)).toHaveLength(1);
        expect(html).toMatch(/<img src="https:\/\/www\.getcebby\.com\/email\/cebu-morning\.jpg"[^>]*alt="cebby"/);
    });
    it('cannot be broken by a scraped title', () => {
        const { html, text, subject } = digest([{ ...event, name: '<img src=x onerror=1>\r\nBcc: x@y.z', slug: '"><script>' }]);
        expect(html).not.toContain('<img src=x');
        expect(html).not.toContain('<script');
        expect(subject).not.toMatch(/[\r\n]/);
        expect(text).not.toContain('\nBcc:');
    });
    it('asks to confirm, and says how to do nothing', () => {
        const { html, text } = confirmationEmail({ token: 't0k', topics: ['Web3', 'Design', 'Mobile'], allEvents: false, lastMinute: false, siteUrl: 'https://www.getcebby.com' });
        for (const part of [html, text]) {
            expect(part).toContain('https://www.getcebby.com/alerts/confirm#t0k');
            expect(part).toContain('Web3, Design and Mobile');
            expect(part).toContain('Ignore it');
            expect(part).not.toContain('last-minute');
        }
    });
    it('names all events and the last-minute email when someone asked for them', () => {
        const { html, text } = confirmationEmail({ token: 't', topics: [], allEvents: true, lastMinute: true, siteUrl: 'https://x.test' });
        for (const part of [html, text]) expect(part).toMatch(/new Cebu tech events on every topic, each checked by us first(<\/strong>)?\.[^]*last-minute email, two a week at most/);
    });
    it('says why a last-minute email came, and what has no topic', () => {
        const mail = digestEmail({
            events: [{ ...event, topics: [] }], lastMinute: true, weekStart: '2027-01-07', manageToken: 'm', unsubscribeToken: 'u',
            siteUrl: 'https://www.getcebby.com',
        });
        expect(mail.subject).toBe('Coming up soon: Cebu AI Night');
        for (const part of [mail.html, mail.text]) {
            for (const want of ['An event coming up soon', 'It starts in the next three days', 'No topic yet', 'two a week at most',
                '/alerts/manage#m', '/alerts/unsubscribe#u']) {
                expect(part).toContain(want);
            }
        }
    });
});

const SECRET = `whsec_${btoa('a test signing secret')}`;
async function signed(body: string, at = Date.now()) {
    const timestamp = String(Math.floor(at / 1000));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('a test signing secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`msg_1.${timestamp}.${body}`));
    return new Headers({
        'svix-id': 'msg_1', 'svix-timestamp': timestamp,
        'svix-signature': `v1,${btoa('wrong')} v1,${btoa(String.fromCharCode(...new Uint8Array(mac)))}`,
    });
}
const report = (type: string, extra = {}) => ({ type, data: { email_id: 'r1', tags: { event_alert: REF }, ...extra } });

describe('the webhook', () => {
    it('believes only what Resend signed, recently', async () => {
        expect(await isFromResend(await signed('{}'), '{}', SECRET)).toBe(true);
        expect(await isFromResend(await signed('{}'), '{"a":1}', SECRET)).toBe(false);
        expect(await isFromResend(await signed('{}', Date.now() - 600_000), '{}', SECRET)).toBe(false);
        expect(await isFromResend(await signed('{}'), '{}', `whsec_${btoa('another secret')}`)).toBe(false);
        expect(await isFromResend(new Headers(), '{}', SECRET)).toBe(false);
    });
    it('stops an address for a hard bounce or a complaint, not for a full mailbox', () => {
        expect(readReport(report('email.bounced', { bounce: { type: 'Permanent' } }))?.kind).toBe('bounce');
        expect(readReport(report('email.bounced', { bounce: { type: 'Transient' } }))).toBe(null);
        expect(readReport(report('email.complained'))?.kind).toBe('complaint');
        expect(readReport(report('email.opened'))).toBe(null);
        expect(readReport({ type: 'email.complained', data: { tags: { other: 'x' } } })).toBe(null);
    });
});

describe('the endpoints', () => {
    function deps(env: Record<string, string> = {}, fetch?: any) {
        const calls: string[] = [];
        const d: HandlerDeps = {
            env: (name) => ({ SUPABASE_URL: 'https://fn.test', ...env })[name],
            functionKey: () => Promise.resolve('right-key'),
            rpc: (name) => {
                calls.push(name);
                return Promise.resolve(name.includes('claim') ? [] : { mode: 'live' });
            },
            fetch,
        };
        return { calls, d };
    }
    const run = (body: unknown, key?: string) =>
        new Request('https://fn.test/event-alerts', { method: 'POST', body: JSON.stringify(body), headers: key ? { 'x-event-alerts-key': key } : {} });

    it('runs only for the scheduler', async () => {
        const { calls, d } = deps({ RESEND_API_KEY: 'k' });
        expect((await handleRun(run({ action: 'digests' }), d)).status).toBe(401);
        expect((await handleRun(run({ action: 'digests' }, 'wrong'), d)).status).toBe(401);
        expect(calls).toEqual([]);
        expect((await handleRun(run({ action: 'digests' }, 'right-key'), d)).status).toBe(200);
    });
    it('claims nothing when there is no provider key', async () => {
        const { calls, d } = deps();
        expect((await handleRun(run({ action: 'digests' }, 'right-key'), d)).status).toBe(500);
        expect(calls).toEqual([]);
    });
    it('a dry run claims and sends nothing', async () => {
        const { calls, d } = deps({ RESEND_API_KEY: 'k' }, () => {
            throw new Error('sent something');
        });
        const body = await (await handleRun(run({ action: 'dry_run' }, 'right-key'), d)).json();
        expect(body.sent).toBe(0);
        expect(calls).toEqual(['event_alert_metrics']);
    });
    it('refuses an unsigned webhook', async () => {
        const { calls, d } = deps({ RESEND_WEBHOOK_SECRET: SECRET });
        const body = JSON.stringify(report('email.complained'));
        expect((await handleWebhook(new Request('https://fn.test/w', { method: 'POST', body }), d)).status).toBe(401);
        expect(calls).toEqual([]);
        expect((await handleWebhook(new Request('https://fn.test/w', { method: 'POST', body, headers: await signed(body) }), d)).status).toBe(200);
        expect(calls).toEqual(['event_alert_provider_report']);
    });
    it('unsubscribes on a POST, never on a GET', async () => {
        const { calls, d } = deps();
        const url = `https://fn.test/u?token=${TOKEN}`;
        const page = await handleUnsubscribe(new Request(url), d);
        expect(page.headers.get('Location')).toBe(`https://www.getcebby.com/alerts/unsubscribe#${TOKEN}`);
        expect(calls).toEqual([]);
        const click = new Request(url, { method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }) });
        expect((await handleUnsubscribe(click, d)).status).toBe(200);
        expect(calls).toEqual(['event_alert_unsubscribe']);
    });
});
