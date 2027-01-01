import { describe, it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import {
    cachedKeyLookup,
    INTERNAL_KEY_HEADER,
    internalCallHeaders,
    refuseUnlessInternal,
} from '../supabase/shared/internal-call.ts';

const KEY = 'a'.repeat(64);

function call(headers: Record<string, string> = {}) {
    return new Request('https://example.test/functions/v1/fb-scraper', {
        method: 'POST',
        headers: { Authorization: 'Bearer public.anon.jwt', ...headers },
        body: '{}',
    });
}

describe('refuseUnlessInternal', () => {
    it('lets a call with the key through', async () => {
        expect(await refuseUnlessInternal(call({ [INTERNAL_KEY_HEADER]: KEY }), async () => KEY, 'test')).toBeNull();
    });

    it('refuses a call that holds only the gateway bearer', async () => {
        const res = await refuseUnlessInternal(call(), async () => KEY, 'test');
        expect(res?.status).toBe(401);
    });

    it('refuses a wrong or partial key', async () => {
        for (const given of ['b'.repeat(64), KEY.slice(0, 63), KEY + 'a', ' ']) {
            const res = await refuseUnlessInternal(call({ [INTERNAL_KEY_HEADER]: given }), async () => KEY, 'test');
            expect(res?.status).toBe(401);
        }
    });

    it('refuses everything when the stored key is blank', async () => {
        const res = await refuseUnlessInternal(call({ [INTERNAL_KEY_HEADER]: '' }), async () => '', 'test');
        expect(res?.status).toBe(401);
    });

    it('refuses with 503 when the key cannot be read', async () => {
        const res = await refuseUnlessInternal(
            call({ [INTERNAL_KEY_HEADER]: KEY }),
            () => Promise.reject(new Error('db down')),
            'test',
        );
        expect(res?.status).toBe(503);
    });

    it('lets calls through only while no key exists yet (before the migration)', async () => {
        expect(await refuseUnlessInternal(call(), async () => null, 'test')).toBeNull();
    });
});

describe('cachedKeyLookup', () => {
    it('reads once a minute and caches only successful reads', async () => {
        let reads = 0;
        let fail = true;
        let t = 0;
        const lookup = cachedKeyLookup(async () => {
            reads++;
            if (fail) throw new Error('db down');
            return `key-${reads}`;
        }, () => t);

        await expect(lookup()).rejects.toThrow('db down');
        fail = false;
        expect(await lookup()).toBe('key-2');
        t = 59_000;
        expect(await lookup()).toBe('key-2');
        t = 61_000;
        expect(await lookup()).toBe('key-3');
        expect(reads).toBe(3);
    });
});

describe('internalCallHeaders', () => {
    it('adds the key when there is one', () => {
        expect(internalCallHeaders('jwt', KEY)).toEqual({
            'Content-Type': 'application/json',
            Authorization: 'Bearer jwt',
            [INTERNAL_KEY_HEADER]: KEY,
        });
        expect(internalCallHeaders('jwt', null)).toEqual({
            'Content-Type': 'application/json',
            Authorization: 'Bearer jwt',
        });
    });
});
