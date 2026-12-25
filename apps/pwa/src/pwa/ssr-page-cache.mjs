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

/** pageKey as a Workbox plugin. It repeats pageKey because it is copied into sw.js on its own. */
export const pageKeyPlugin = {
    cacheKeyWillBeUsed: async ({ request }) => {
        const url = new URL(request.url);
        const path = url.pathname.replace(/(.)\/$/, '$1');
        const date = path === '/calendar' ? url.searchParams.get('date') : null;
        return url.origin + path + (date ? `?date=${encodeURIComponent(date)}` : '');
    },
};
