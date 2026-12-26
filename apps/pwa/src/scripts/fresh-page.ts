/**
 * A page kept on the device opens at once, however old it is, and the service
 * worker asks for the latest one behind it. This shows the latest one, or says
 * there is one when the visitor has already started using the page. Without a
 * connection it says when the page was saved.
 */
import { nextStep, readCopy, savedNote, type Copy } from '../lib/saved-copy';
import { isCachedSsrPage, pageKey } from '../pwa/ssr-page-cache.mjs';

/** Waits between looks. The last is about 30 seconds in, for slow connections. */
const CHECKS_MS = [400, 600, 1000, 2000, 4000, 8000, 14_000];
/** After this, someone is reading, even without scrolling. */
const READING_MS = 5000;

const url = new URL(location.href);
const meta = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? '';
const mine: Copy = { renderedAt: Number(meta('rendered-at')), version: meta('details-version') };
const kept = mine.renderedAt > 0 && isCachedSsrPage({ url });

let used = false;
for (const type of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'scroll']) {
    window.addEventListener(type, () => (used = true), { once: true, passive: true });
}

async function latest(): Promise<Copy | undefined> {
    const cache = await caches.open('ssr-pages-cache');
    const response = await cache.match(pageKey(location.href));
    return response && readCopy(await response.text());
}

async function isGone() {
    const { status } = await fetch(url.pathname, { cache: 'no-store' }).catch(() => ({ status: 0 }));
    return status === 404 || status === 410;
}

/** Calls `tell` when there is something newer that wasn't shown. */
export async function watchForUpdates(tell: (message: string) => void) {
    // Pages without event details, such as the 404 page, have nothing to go out of date.
    if (!kept || !mine.version || !navigator.serviceWorker?.controller) return;
    const started = performance.now();
    try {
        // Not kept, so a copy that is missing later doesn't mean the event was removed.
        if (!(await latest()) && Date.now() - mine.renderedAt < 60_000) return;
        for (const wait of CHECKS_MS) {
            await new Promise((done) => setTimeout(done, wait));
            const copy = await latest();
            // A new version of Cebby also empties the cache, so ask before calling an event removed.
            if (!copy && !(await isGone())) continue;
            const step = nextStep(mine, copy, used || performance.now() - started > READING_MS);
            if (step === 'wait') continue;
            if (step === 'swap') location.reload();
            const event = url.pathname.startsWith('/events/');
            if (step === 'tell-updated') tell(event ? 'This event was updated.' : 'Some events were updated.');
            if (step === 'tell-removed') tell('This event is no longer listed on Cebby.');
            return;
        }
    } catch {
        // Storage can be blocked. The page still works as it is.
    }
}

const note = document.querySelector<HTMLElement>('#saved-note');
const showNote = (offline: boolean) => {
    if (!note || !kept) return;
    // Saved and Search have no event details of their own, so no date to give.
    if (offline) {
        note.textContent = mine.version ? savedNote(mine.renderedAt) : "You're offline. Details may have changed.";
    }
    note.hidden = !offline;
    // The page and its floating buttons start below the note.
    if (offline) document.documentElement.style.setProperty('--top', `${note.offsetHeight}px`);
    else document.documentElement.style.removeProperty('--top');
};
showNote(!navigator.onLine);
window.addEventListener('offline', () => showNote(true));
window.addEventListener('online', () => showNote(false));
// A phone can have signal and still not reach Cebby. The service worker says so.
navigator.serviceWorker?.addEventListener('message', ({ data }) => {
    if (data?.type === 'page-fetch-failed' && data.path === url.pathname) showNote(true);
});
