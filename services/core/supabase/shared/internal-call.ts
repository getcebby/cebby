import { createHash, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js';

async function readInternalKey(): Promise<string | null> {
    const { supabase } = await import('./client.ts');
    // app_secrets is not included in the repository's generated Database type.
    const { data, error } = await (supabase as SupabaseClient).from('app_secrets').select('value')
        .eq('name', 'internal_fn_key').maybeSingle();
    if (error) throw error;
    return data?.value ?? null;
}

/** Read the expected key on every request; never log credentials or database errors. */
export async function requireInternalCall(
    req: Request,
    readKey: () => Promise<string | null> = readInternalKey,
): Promise<Response | null> {
    let expected: string | null;
    try {
        expected = await readKey();
        if (typeof expected !== 'string' || !expected.trim()) throw new Error('Key unavailable');
    } catch {
        return Response.json({ error: 'Internal call unavailable' }, { status: 503 });
    }

    const supplied = req.headers.get('x-cebby-internal-key');
    if (supplied === null) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Fixed-size digests allow timingSafeEqual to handle keys of any length.
    const digest = (value: string) => createHash('sha256').update(value).digest();
    if (!timingSafeEqual(digest(supplied), digest(expected))) {
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    return null;
}
