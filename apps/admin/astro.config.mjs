import { defineConfig, envField } from 'astro/config';
import node from '@astrojs/node';

// Local-only operator tool. SSR via the Node adapter so HTTP basic auth in
// middleware can intercept every request. Portless publishes the dev server at
// https://cebby-admin.localhost:1355 (proxy pinned to 1355 in the dev script so
// it never needs sudo); 4322 remains the direct fallback port for dev:app.
// Tailwind runs through PostCSS (postcss.config.cjs).
export default defineConfig({
    output: 'server',
    adapter: node({ mode: 'standalone' }),
    server: {
        port: 4322,
        host: '127.0.0.1',
    },
    // Read when the server runs, so secrets stay out of the build. Optional so
    // the app's own "missing config" messages still show when one isn't set.
    env: {
        schema: {
            SUPABASE_SERVICE_ROLE_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
            ADMIN_PASSWORD: envField.string({ context: 'server', access: 'secret', optional: true }),
        },
    },
});
