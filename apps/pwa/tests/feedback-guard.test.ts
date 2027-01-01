import { describe, expect, it } from 'vitest';
import {
    guardFeedbackRequest,
    HONEYPOT_FIELD,
    MAX_BODY_BYTES,
    OVERALL_LIMIT,
    PER_VISITOR_LIMIT,
    visitorKey,
    WINDOW_SECONDS,
} from '../src/lib/feedback-guard';

const SITE = 'https://www.getcebby.com';

function memoryCache() {
    const saved = new Map<string, Response>();
    const cache = {
        match: async (key: string) => saved.get(key)?.clone(),
        put: async (key: string, response: Response) => void saved.set(key, response),
    } as unknown as Cache;
    return { cache, saved };
}

function post(body: unknown, headers: Record<string, string> = {}) {
    return new Request(`${SITE}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: SITE, ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
    });
}

describe('guardFeedbackRequest', () => {
    it('passes a message sent from the form', async () => {
        const result = await guardFeedbackRequest(post({ message: 'The map is wrong' }));
        expect(result).toEqual({ ok: true, payload: { message: 'The map is wrong' } });
    });

    it('refuses a request from another site', async () => {
        const result = await guardFeedbackRequest(post({ message: 'hi' }, { Origin: 'https://example.com' }));
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.response.status).toBe(403);
    });

    it('refuses a request with no Origin header', async () => {
        const request = new Request(`${SITE}/api/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: 'hi' }),
        });
        const result = await guardFeedbackRequest(request);
        expect(!result.ok && result.response.status).toBe(403);
    });

    it('refuses a form-encoded body', async () => {
        const result = await guardFeedbackRequest(
            post('message=hi', { 'Content-Type': 'application/x-www-form-urlencoded' }),
        );
        expect(!result.ok && result.response.status).toBe(415);
    });

    it('refuses a body over the cap and broken JSON', async () => {
        const big = await guardFeedbackRequest(post({ message: 'x'.repeat(MAX_BODY_BYTES) }));
        expect(!big.ok && big.response.status).toBe(413);
        const broken = await guardFeedbackRequest(post('{"message":'));
        expect(!broken.ok && broken.response.status).toBe(400);
        const list = await guardFeedbackRequest(post([1, 2]));
        expect(!list.ok && list.response.status).toBe(400);
    });

    it('answers a filled hidden field with the usual thanks and goes no further', async () => {
        const result = await guardFeedbackRequest(post({ message: 'buy now', [HONEYPOT_FIELD]: 'https://spam.test' }));
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.response.status).toBe(200);
            expect(await result.response.json()).toEqual({ success: true });
        }
    });

    it('lets one visitor send a few, then asks them to wait', async () => {
        const { cache } = memoryCache();
        const send = () => guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: '203.0.113.7', now: 0 });
        for (let i = 0; i < PER_VISITOR_LIMIT; i++) expect((await send()).ok).toBe(true);
        const over = await send();
        expect(!over.ok && over.response.status).toBe(429);
        if (!over.ok) expect(over.response.headers.get('Retry-After')).toBe(String(WINDOW_SECONDS));

        // Someone else is unaffected, and the same visitor can send again in the next window.
        expect((await guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: '198.51.100.2', now: 0 })).ok)
            .toBe(true);
        const later = await guardFeedbackRequest(post({ message: 'hi' }), {
            cache,
            clientIp: '203.0.113.7',
            now: WINDOW_SECONDS * 1000,
        });
        expect(later.ok).toBe(true);
    });

    it('caps everyone together in a window', async () => {
        const { cache } = memoryCache();
        for (let i = 0; i < OVERALL_LIMIT; i++) {
            const result = await guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: `10.0.${i}.1`, now: 0 });
            expect(result.ok).toBe(true);
        }
        const over = await guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: '10.9.9.9', now: 0 });
        expect(!over.ok && over.response.status).toBe(429);
    });

    it('keeps no IP address in the cache keys', async () => {
        const { cache, saved } = memoryCache();
        await guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: '203.0.113.7', now: 0 });
        const keys = [...saved.keys()];
        expect(keys.length).toBe(2);
        expect(keys.every((key) => key.startsWith(`${SITE}/__feedback-throttle/`))).toBe(true);
        expect(keys.some((key) => key.includes('203.0.113.7'))).toBe(false);
    });

    it('still lets the message through when the cache fails or is missing', async () => {
        const broken = {
            match: async () => {
                throw new Error('cache down');
            },
            put: async () => undefined,
        } as unknown as Cache;
        expect((await guardFeedbackRequest(post({ message: 'hi' }), { cache: broken, clientIp: '1.2.3.4' })).ok)
            .toBe(true);
        expect((await guardFeedbackRequest(post({ message: 'hi' }), { clientIp: '1.2.3.4' })).ok).toBe(true);
    });

    it('stops reading a body that passes the cap without saying how long it is', async () => {
        const chunk = new TextEncoder().encode('x'.repeat(8 * 1024));
        let pulled = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulled++;
                controller.enqueue(chunk);
            },
        });
        const request = new Request(`${SITE}/api/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: SITE },
            body: stream,
            duplex: 'half',
        } as RequestInit);
        const result = await guardFeedbackRequest(request);
        expect(!result.ok && result.response.status).toBe(413);
        expect(pulled).toBeLessThan(10);
    });

    it('turns away an empty message before it counts against the limits', async () => {
        const { cache, saved } = memoryCache();
        const result = await guardFeedbackRequest(post({ message: '   ' }), { cache, clientIp: '1.2.3.4', now: 0 });
        expect(!result.ok && result.response.status).toBe(400);
        expect(saved.size).toBe(0);
    });

    it('counts an IPv6 /64 as one visitor and an IPv4 address on its own', () => {
        expect(visitorKey('2001:db8:1:2:aaaa::1')).toBe(visitorKey('2001:0db8:0001:0002:ffff:1:2:3'));
        expect(visitorKey('2001:db8:1:2::1')).not.toBe(visitorKey('2001:db8:1:3::1'));
        expect(visitorKey('2001:db8::1')).toBe('2001:0db8:0000:0000::/64');
        expect(visitorKey('203.0.113.7')).toBe('203.0.113.7');
        expect(visitorKey('203.0.113.7')).not.toBe(visitorKey('203.0.113.8'));
    });

    it('shares one count across a visitor\'s IPv6 /64', async () => {
        const { cache } = memoryCache();
        for (let i = 0; i < PER_VISITOR_LIMIT; i++) {
            const ip = `2001:db8:1:2::${i + 1}`;
            expect((await guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: ip, now: 0 })).ok).toBe(true);
        }
        const over = await guardFeedbackRequest(post({ message: 'hi' }), { cache, clientIp: '2001:db8:1:2::99', now: 0 });
        expect(!over.ok && over.response.status).toBe(429);
    });
});
