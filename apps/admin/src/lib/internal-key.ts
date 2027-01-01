// The import functions (Edge Functions) accept internal callers only: besides a
// valid bearer, the request must carry app_secrets.internal_fn_key in this
// header. Same contract as services/core/supabase/shared/internal-call.ts.

export const INTERNAL_KEY_HEADER = 'x-cebby-internal-key';
export const INTERNAL_KEY_NAME = 'internal_fn_key';

type KeyQuery = () => PromiseLike<{ data: { value: string } | null; error: { message: string } | null }>;

/**
 * The key, or null before migration 20261224037000 has created it. Throws when
 * it can't be read. `query` selects `value` from app_secrets by INTERNAL_KEY_NAME.
 */
export async function readInternalKey(query: KeyQuery): Promise<string | null> {
    const { data, error } = await query();
    if (error) throw new Error(`could not read app_secrets.${INTERNAL_KEY_NAME}: ${error.message}`);
    return data?.value ?? null;
}

/** Request headers for an import function, with the key when there is one. */
export function edgeFunctionHeaders(bearer: string, key: string | null): Record<string, string> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
    };
    if (key) headers[INTERNAL_KEY_HEADER] = key;
    return headers;
}
