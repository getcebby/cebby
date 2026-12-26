// How the service worker keeps server-rendered pages (astro.config.mjs,
// runtimeCaching). Workbox copies each function's source into the generated
// sw.js, so a function must not use anything outside its own body.
// public/sw-pages.js fills the same cache when the service worker installs.

/** Pages that open from the visitor's device, and are renewed behind the scenes. */
export function isCachedSsrPage({ url }) {
    // Anything else, such as /status, sign-in and the API, always asks the server.
    const path = url.pathname.replace(/(.)\/$/, '$1');
    // Results belong to one search, so only the empty page is kept.
    if (path === '/search') return !url.searchParams.has('q') && !url.searchParams.has('page');
    return (
        ['/', '/events', '/calendar', '/saved', '/partners', '/first-event', '/how-cebby-verifies-events'].includes(
            path,
        ) || /^\/(events|venues)\/[^/]+$/.test(path)
    );
}

/** One copy per page: a shared link's ?utm_source or a trailing slash is the same page. */
export function pageKey(href) {
    const url = new URL(href);
    const path = url.pathname.replace(/(.)\/$/, '$1');
    const date = path === '/calendar' ? url.searchParams.get('date') : null;
    return url.origin + path + (date ? `?date=${encodeURIComponent(date)}` : '');
}

/** For Workbox. It repeats pageKey because each function is copied into sw.js on its own. */
export const pageKeyPlugin = {
    cacheKeyWillBeUsed: async ({ request }) => {
        const url = new URL(request.url);
        const path = url.pathname.replace(/(.)\/$/, '$1');
        const date = path === '/calendar' ? url.searchParams.get('date') : null;
        return url.origin + path + (date ? `?date=${encodeURIComponent(date)}` : '');
    },
    // Workbox keeps the old copy when the new answer isn't a page. An event that
    // was removed must go from the device too.
    fetchDidSucceed: async ({ request, response }) => {
        if (response.status === 404 || response.status === 410) {
            const url = new URL(request.url);
            const cache = await caches.open('ssr-pages-cache');
            await cache.delete(url.origin + url.pathname.replace(/(.)\/$/, '$1'));
        }
        return response;
    },
    // The visitor is looking at a saved copy, and we couldn't check it.
    fetchDidFail: async ({ request }) => {
        for (const client of await self.clients.matchAll({ type: 'window' })) {
            client.postMessage({ type: 'page-fetch-failed', path: new URL(request.url).pathname });
        }
    },
};
