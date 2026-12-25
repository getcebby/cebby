import { describe, expect, it } from 'vitest';
import { CACHE_STATUS, cachedPage } from '../src/lib/page-cache';

const CONTROL = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';

function setup() {
    const saved = new Map<string, Response>();
    const waiting: Promise<unknown>[] = [];
    const state = { now: 0, renders: 0, status: 200, control: CONTROL };
    const cache = {
        match: async (key: string) => saved.get(key)?.clone(),
        put: async (key: string, response: Response) => void saved.set(key, response),
    } as unknown as Cache;
    const visit = async () => {
        const response = await cachedPage({
            cache,
            key: 'https://www.getcebby.com/?build=1',
            render: async () =>
                new Response(`page ${++state.renders}`, {
                    status: state.status,
                    headers: { 'Cache-Control': state.control },
                }),
            waitUntil: (work) => void waiting.push(work),
            now: () => state.now,
        });
        const body = await response.text();
        await Promise.all(waiting.splice(0));
        return { body, response, how: response.headers.get(CACHE_STATUS) };
    };
    return { state, visit, saved, cache };
}

describe('cachedPage', () => {
    it('renders once for every visit within a minute', async () => {
        const { state, visit } = setup();
        expect(await visit()).toMatchObject({ body: 'page 1', how: 'miss' });
        state.now = 59_000;
        expect(await visit()).toMatchObject({ body: 'page 1', how: 'hit' });
    });

    it('serves the old copy after a minute and has a new one for the next visit', async () => {
        const { state, visit } = setup();
        await visit();
        state.now = 61_000;
        expect(await visit()).toMatchObject({ body: 'page 1', how: 'stale' });
        expect(await visit()).toMatchObject({ body: 'page 2', how: 'hit' });
    });

    it('never serves a copy older than six minutes', async () => {
        const { state, visit } = setup();
        await visit();
        state.now = 360_000;
        expect(await visit()).toMatchObject({ body: 'page 2', how: 'miss' });
    });

    it('keeps the good copy when a new one fails', async () => {
        const { state, visit } = setup();
        await visit();
        state.now = 61_000;
        state.status = 503;
        await visit();
        expect(await visit()).toMatchObject({ body: 'page 1', how: 'stale' });
    });

    it('does not keep a page that failed or says no-store', async () => {
        const { state, visit, saved } = setup();
        state.status = 503;
        await visit();
        state.status = 200;
        state.control = 'no-store';
        await visit();
        expect(saved.size).toBe(0);
    });

    it('gives browsers the page’s own cache header, not the stored one', async () => {
        const { visit } = setup();
        await visit();
        const { response } = await visit();
        expect(response.headers.get('Cache-Control')).toBe(CONTROL);
        expect([...response.headers.keys()].filter((k) => k.startsWith('x-cebby'))).toEqual([CACHE_STATUS]);
    });

    it('still serves the page when the cache is down', async () => {
        const down = async () => {
            throw new Error('down');
        };
        const waiting: Promise<unknown>[] = [];
        const response = await cachedPage({
            cache: { match: down, put: down } as unknown as Cache,
            key: 'https://www.getcebby.com/',
            render: async () => new Response('page', { headers: { 'Cache-Control': CONTROL } }),
            waitUntil: (work) => void waiting.push(work),
        });
        expect(await response.text()).toBe('page');
        await Promise.all(waiting);
    });
});
