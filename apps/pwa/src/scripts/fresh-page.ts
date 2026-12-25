/**
 * A page kept on the device opens at once, however old it is, and the service
 * worker fetches a new one behind it. When the old one is well out of date and
 * the visitor hasn't started using it, swap in the new one.
 */
import { pageKey } from '../pwa/ssr-page-cache.mjs';

const OLD_MS = 10 * 60_000;
const CHECKS_MS = [500, 1000, 2000, 4000];
const RENDERED = /<meta name="rendered-at" content="(\d+)"/;

const mine = Number(document.querySelector<HTMLMetaElement>('meta[name="rendered-at"]')?.content);
if (mine && Date.now() - mine > OLD_MS && navigator.serviceWorker?.controller) swapWhenReady();

async function swapWhenReady() {
    let used = false;
    for (const type of ['pointerdown', 'touchstart', 'wheel', 'keydown', 'scroll']) {
        window.addEventListener(type, () => (used = true), { once: true, passive: true });
    }
    for (const wait of CHECKS_MS) {
        await new Promise((done) => setTimeout(done, wait));
        if (used) return;
        const copy = await caches
            .open('ssr-pages-cache')
            .then((cache) => cache.match(pageKey(location.href)))
            .then((response) => response?.text())
            .catch(() => undefined);
        // Only ever to a newer page, so this can't go round in circles.
        if (!used && Number(copy?.match(RENDERED)?.[1]) - mine > OLD_MS) return location.reload();
    }
}
