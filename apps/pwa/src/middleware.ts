import { defineMiddleware } from 'astro:middleware';
import { cachedPage } from './lib/page-cache';

export const onRequest = defineMiddleware((context, next) => {
    // The homepage is the same for every visitor and ignores its query string.
    // Checked in this order because prerendered pages have no runtime.
    if (import.meta.env.DEV || context.url.pathname !== '/' || context.request.method !== 'GET') return next();
    const runtime = context.locals.runtime;
    if (!runtime?.caches) return next();

    return cachedPage({
        cache: runtime.caches.default as unknown as Cache,
        // The build is in the key: an older build's page asks for scripts and styles that are gone.
        key: `${context.url.origin}/?build=${encodeURIComponent(__DATE__)}`,
        render: next,
        waitUntil: (work) => runtime.ctx.waitUntil(work),
    });
});
