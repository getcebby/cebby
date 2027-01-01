/** Ties the handlers to the database and the environment. Not for tests: importing it needs both. */
import { supabase } from '@service/core/supabase/shared/client.ts';
import type { HandlerDeps } from './handlers.ts';

// The event_alert_* tables and functions aren't in the generated Database types yet.
const db = supabase as any;

const deps: HandlerDeps = {
    env: (name) => Deno.env.get(name),
    rpc: async (name, args) => {
        const { data, error } = await db.rpc(name, args);
        if (error) throw new Error(`${name}: ${error.message}`);
        return data;
    },
    functionKey: async () => {
        const { data, error } = await db.from('event_alert_settings').select('function_key').single();
        if (error) throw new Error(`event_alert_settings: ${error.message}`);
        return data.function_key;
    },
};

export function serve(name: string, handler: (req: Request, deps: HandlerDeps) => Promise<Response>) {
    Deno.serve(async (req) => {
        try {
            return await handler(req, deps);
        } catch (error) {
            console.error(`[${name}]`, error instanceof Error ? error.message : error);
            return new Response(JSON.stringify({ error: 'Something went wrong' }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
            });
        }
    });
}
