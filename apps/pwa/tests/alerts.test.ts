import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/client', () => ({ PUBLIC_SUPABASE_URL: 'https://supabase.test' }));
vi.mock('astro:env/server', () => ({ SUPABASE_SERVICE_ROLE_KEY: 'service-role' }));
const rpc = vi.fn();
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc }) }));

const { signupState } = await import('../src/lib/alerts');
const subscribe = (await import('../src/pages/api/alerts/subscribe')).POST;
const preferences = (await import('../src/pages/api/alerts/preferences')).POST;
const confirm = (await import('../src/pages/api/alerts/confirm')).POST;

const TOKEN = 'a'.repeat(64);
const call = (route: any, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }): Promise<Response> =>
    route({
        request: new Request('https://www.getcebby.com/api/alerts/x', {
            method: 'POST',
            headers,
            body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
    });
const answers = (data: unknown, error: unknown = null) => rpc.mockResolvedValue({ data, error });

beforeEach(() => {
    rpc.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the sign-up form on a page', () => {
    it('is off when the database cannot say, so a page never fails because of it', async () => {
        answers(null, { message: 'function does not exist' });
        expect(await signupState()).toEqual({ mode: 'off', topics: [] });
        rpc.mockRejectedValue(new Error('network'));
        expect((await signupState()).mode).toBe('off');
    });
});

describe('POST /api/alerts/subscribe', () => {
    it('passes on the address, real topic ids, the visitor and the consent version', async () => {
        answers('ok');
        const response = await call(
            subscribe,
            { email: 'ana@example.com', topics: [5, '6', -1, 1.5, null] },
            { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
        );
        expect(await response.json()).toEqual({ state: 'ok' });
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(rpc).toHaveBeenCalledWith('event_alert_subscribe', {
            p_email: 'ana@example.com',
            p_tag_ids: [5],
            p_ip: '203.0.113.9',
            p_consent_version: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            p_last_minute: false,
            p_all_events: false,
        });
    });
    it('passes on the last-minute choice only when it is ticked', async () => {
        answers('ok');
        await call(subscribe, { email: 'ana@example.com', topics: [5], lastMinute: true });
        expect(rpc.mock.calls[0][1].p_last_minute).toBe(true);
        await call(subscribe, { email: 'ana@example.com', topics: [5], lastMinute: 'yes' });
        expect(rpc.mock.calls[1][1].p_last_minute).toBe(false);
    });
    it('passes on all tech events, with no topic needed', async () => {
        answers('ok');
        await call(subscribe, { email: 'ana@example.com', topics: [], allEvents: true });
        expect(rpc.mock.calls[0][1]).toMatchObject({ p_tag_ids: [], p_all_events: true });
    });
    it('counts a whole IPv6 /64 as one visitor', async () => {
        answers('ok');
        for (const ip of ['2001:db8:1:2::5', '2001:db8:1:2:aaaa:bbbb:cccc:dddd']) {
            await call(subscribe, { email: 'ana@example.com', topics: [5] }, { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip });
        }
        expect(rpc.mock.calls.map(([, args]) => args.p_ip)).toEqual(Array(2).fill('2001:0db8:0001:0002::/64'));
    });
    it('stops reading a body that is too long', async () => {
        let sent = 0;
        const body = new ReadableStream({
            pull(controller) {
                // Far more than is allowed, and never more than asked for.
                if (++sent > 1000) return controller.close();
                controller.enqueue(new TextEncoder().encode(' '.repeat(1000)));
            },
        });
        const request = new Request('https://www.getcebby.com/api/alerts/x', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body, duplex: 'half',
        } as RequestInit);
        expect((await (subscribe as any)({ request })).status).toBe(400);
        expect(sent).toBeLessThan(10);
        expect(rpc).not.toHaveBeenCalled();
    });
    it('refuses what a form on another site could send', async () => {
        const response = await call(subscribe, '{"email":"ana@example.com","topics":[5]}', { 'Content-Type': 'text/plain' });
        expect(response.status).toBe(400);
        expect(rpc).not.toHaveBeenCalled();
    });
    it('tells a bot it worked, and does nothing', async () => {
        const response = await call(subscribe, { email: 'ana@example.com', topics: [5], website: 'https://spam.example' });
        expect(await response.json()).toEqual({ state: 'ok' });
        expect(rpc).not.toHaveBeenCalled();
    });
    it('says too many tries with a 429', async () => {
        answers('slow_down');
        expect((await call(subscribe, { email: 'ana@example.com', topics: [5] })).status).toBe(429);
    });
    it('never repeats a database error', async () => {
        answers(null, { message: 'secret detail' });
        const response = await call(subscribe, { email: 'ana@example.com', topics: [5] });
        expect(response.status).toBe(500);
        expect(await response.text()).toBe('{"state":"error"}');
    });
});

describe('POST /api/alerts/preferences', () => {
    it('leaves the last-minute choice alone when the page does not send one', async () => {
        answers({ state: 'saved' });
        await call(preferences, { token: TOKEN, topics: [5] });
        expect(rpc).toHaveBeenCalledWith('event_alert_set_topics', { p_token: TOKEN, p_tag_ids: [5], p_last_minute: null, p_all_events: false });
        await call(preferences, { token: TOKEN, topics: [5], lastMinute: false });
        expect(rpc.mock.calls[1][1].p_last_minute).toBe(false);
    });
});

describe('POST /api/alerts/confirm', () => {
    it('passes a token on', async () => {
        answers({ state: 'confirmed' });
        expect(await (await call(confirm, { token: TOKEN })).json()).toEqual({ state: 'confirmed' });
        expect(rpc).toHaveBeenCalledWith('event_alert_confirm', { p_token: TOKEN });
    });
    it('does not ask the database about anything else', async () => {
        for (const token of ['', 'short', `${TOKEN}x`, 7, null]) {
            expect(await (await call(confirm, { token })).json()).toEqual({ state: 'unknown' });
        }
        expect(rpc).not.toHaveBeenCalled();
    });
});
