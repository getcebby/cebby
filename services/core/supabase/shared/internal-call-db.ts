// internal-call.ts bound to the service-role client. Import this from function
// entrypoints; tests import internal-call.ts instead.
import { supabase } from './client.ts';
import { cachedKeyLookup, INTERNAL_KEY_NAME, refuseUnlessInternal } from './internal-call.ts';

/** app_secrets.internal_fn_key, cached for a minute; null until the migration has created it. */
export const getInternalKey = cachedKeyLookup(async () => {
    const { data, error } = await (supabase as any)
        .from('app_secrets')
        .select('value')
        .eq('name', INTERNAL_KEY_NAME)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as { value: string } | null)?.value ?? null;
});

/** Null when the caller holds the internal key, otherwise the 401/503 to return. */
export function refuseExternalCall(req: Request, fnName: string): Promise<Response | null> {
    return refuseUnlessInternal(req, getInternalKey, fnName);
}
