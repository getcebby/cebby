import type { APIRoute } from 'astro';
import { supabase } from '../../../lib/supabase';
import { parseLumaPath } from '../../../lib/luma-path';

export const prerender = false;

/**
 * Set or clear the Luma page an account is imported from. Form-encoded POST
 * from /orgs. Only Luma accounts can be changed here.
 *
 * Form fields:
 *   - account_id (required)
 *   - path       Luma link or path; empty clears it, which stops the imports
 */
const back = (flash: 'error' | 'success', msg: string) => '/orgs?flash=' + flash + '&msg=' + encodeURIComponent(msg);

export const POST: APIRoute = async ({ request, redirect }) => {
    let formData: FormData;
    try {
        formData = await request.formData();
    } catch {
        return redirect(back('error', 'Invalid form data'), 303);
    }

    const accountId = formData.get('account_id')?.toString().trim() ?? '';
    const rawPath = formData.get('path');
    if (!accountId || rawPath === null) return redirect(back('error', 'Nothing to change'), 303);

    const parsed = parseLumaPath(rawPath.toString());
    if ('error' in parsed) return redirect(back('error', parsed.error), 303);
    const { path } = parsed;

    const { data: account, error: fetchError } = await supabase
        .from('accounts')
        .select('name, account_details')
        .eq('account_id', accountId)
        .eq('type', 'luma')
        .maybeSingle();
    if (fetchError) return redirect(back('error', `Lookup failed: ${fetchError.message}`), 303);
    if (!account) return redirect(back('error', `No Luma account ${accountId}`), 303);

    // account_details.path is the older home of the same value; keep them equal.
    const accountDetails = { ...(account.account_details as Record<string, unknown> | null) };
    if (path) accountDetails.path = path;
    else delete accountDetails.path;

    const { error: updateError } = await supabase
        .from('accounts')
        .update({ discovery_path: path, account_details: accountDetails })
        .eq('account_id', accountId)
        .eq('type', 'luma');
    if (updateError) return redirect(back('error', `Update failed: ${updateError.message}`), 303);

    return redirect(
        back('success', path ? `"${account.name}" now imports from luma.com/${path}.` : `"${account.name}" no longer has a Luma page to import from.`),
        303,
    );
};
