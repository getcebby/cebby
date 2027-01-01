export const INTERNAL_KEY_HEADER = 'x-cebby-internal-key';
export const INTERNAL_KEY_NAME = 'internal_fn_key';

type KeyQuery = () => PromiseLike<{ data: { value: string } | null; error: { message: string } | null }>;

export async function readInternalKey(query: KeyQuery): Promise<string> {
    const { data, error } = await query();
    if (error) throw new Error(`could not read app_secrets.${INTERNAL_KEY_NAME}: ${error.message}`);
    if (!data?.value) throw new Error("Internal function key is missing");
    return data.value;
}

/** Request headers for an import function, with the internal key. */
export function edgeFunctionHeaders(bearer: string, key: string): Record<string, string> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearer}`,
    };
    headers[INTERNAL_KEY_HEADER] = key;
    return headers;
}
