/* Runs inside the service worker (importScripts in astro.config.mjs).
 *
 * Fills the page cache when a version of Cebby installs: on the first visit, so
 * the main pages open without a connection, and on an update, because pages of
 * the old version ask for styles and scripts that the new one removes. */
const PAGES = 'ssr-pages-cache';
const MAIN = ['/', '/events', '/calendar', '/saved', '/search'];
const RECENT = 10;

async function fillPages() {
    const cache = await caches.open(PAGES);
    const old = await cache.keys();
    // The page being read right now came before the service worker, so nothing kept it.
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const isEventPage = (path) => /^\/(events|venues)\/[^/]+$/.test(path);
    const recent = [...open, ...old.reverse()]
        .map(({ url }) => new URL(url).pathname.replace(/(.)\/$/, '$1'))
        .filter(isEventPage);
    const paths = [...MAIN, ...[...new Set(recent)].slice(0, RECENT)];

    await Promise.all(old.map((request) => cache.delete(request)));
    await save(cache, paths);
}

function save(cache, paths) {
    return Promise.allSettled(
        paths.map(async (path) => {
            const response = await fetch(path, { credentials: 'same-origin', cache: 'reload' });
            if (response.status === 200) await cache.put(self.location.origin + path, response);
        }),
    );
}

/** The main pages again, if anything emptied the cache while this version waited its turn. */
async function saveMissing() {
    const cache = await caches.open(PAGES);
    const saved = await Promise.all(MAIN.map((path) => cache.match(self.location.origin + path)));
    await save(
        cache,
        MAIN.filter((_, i) => !saved[i]),
    );
}

self.addEventListener('install', (event) => {
    // A page that can't be fetched must not stop the install.
    event.waitUntil(fillPages().catch(() => {}));
});

// Not waited for: the page being opened now shouldn't wait for these.
self.addEventListener('activate', () => void saveMissing().catch(() => {}));
