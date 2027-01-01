// sync-account.ts bound to the service-role client.
import { supabase } from './client.ts';
import type { Tables } from './database.types.ts';

/** The accounts row with this id, or null. Throws when the database can't be read. */
export async function lookupAccountRow(accountId: string): Promise<Tables<'accounts'> | null> {
    const { data, error } = await supabase.from('accounts').select('*').eq('account_id', accountId).maybeSingle();
    if (error) throw new Error(`account lookup failed: ${error.message}`);
    return data;
}
