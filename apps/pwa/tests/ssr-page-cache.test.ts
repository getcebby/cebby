import { describe, expect, it } from 'vitest';
import { isCachedSsrPage, pageKey, pageKeyPlugin } from '../src/pwa/ssr-page-cache.mjs';

const cached = (path: string) => isCachedSsrPage({ url: new URL(path, 'https://www.getcebby.com') });

describe('isCachedSsrPage', () => {
    it('serves the feed, calendar and event pages from the service worker cache', () => {
        expect(cached('/')).toBe(true);
        expect(cached('/events')).toBe(true);
        expect(cached('/events/some-event')).toBe(true);
        expect(cached('/calendar')).toBe(true);
        expect(cached('/partners/')).toBe(true);
    });

    it('never caches the status page, so a browser shows current checks or the 503', () => {
        expect(cached('/status')).toBe(false);
        expect(cached('/status/')).toBe(false);
    });
});

describe('pages that work offline', () => {
    it('keeps Saved, venues and the empty search page, but no search results', () => {
        expect(cached('/saved')).toBe(true);
        expect(cached('/venues/enspace')).toBe(true);
        expect(cached('/search')).toBe(true);
        expect(cached('/search?q=ai')).toBe(false);
    });

    it('never keeps sign-in, account or API pages', () => {
        for (const path of [
            '/auth/callback',
            '/auth/callback/',
            '/profile',
            '/my-events',
            '/api/search',
            '/admin-rsvp',
        ]) {
            expect(cached(path)).toBe(false);
        }
    });
});

describe('pageKey', () => {
    const key = (path: string) => pageKey(`https://www.getcebby.com${path}`);

    it('is the same for a shared link and for a trailing slash', () => {
        expect(key('/events/x?utm_source=fb&fbclid=1')).toBe(key('/events/x'));
        expect(key('/events/')).toBe(key('/events'));
        expect(key('/?utm_source=fb')).toBe('https://www.getcebby.com/');
    });

    it('keeps each month of the calendar apart', () => {
        expect(key('/calendar?date=2027-01')).not.toBe(key('/calendar'));
    });

    it('matches the copy that runs in the service worker', async () => {
        for (const path of ['/', '/?a=1', '/events/', '/events/x?a=1', '/calendar?date=2027-01&a=1', '/calendar']) {
            const request = new Request(`https://www.getcebby.com${path}`);
            expect(await pageKeyPlugin.cacheKeyWillBeUsed({ request })).toBe(key(path));
        }
    });
});
