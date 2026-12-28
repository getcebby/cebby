import type { APIRoute } from 'astro';
import { isCommunityId, readCommunityForm } from '../../lib/community-form';
import { supabase } from '../../lib/supabase';

export const prerender = false;

/**
 * Create or update a community of the public API. Form-encoded POST from /communities.
 * Everything is checked before the first write, so a refused form changes nothing.
 */
export const POST: APIRoute = async ({ request, redirect }) => {
    const back = (flash: 'error' | 'success', msg: string, id = '') =>
        redirect(`/communities?flash=${flash}&msg=${encodeURIComponent(msg)}${id && `#${id}`}`, 303);

    let form: FormData;
    try {
        form = await request.formData();
    } catch {
        return back('error', 'Invalid form data');
    }
    const id = form.get('id')?.toString().trim() ?? '';
    const isNew = form.get('_action')?.toString() === 'create';
    if (!isCommunityId(id)) return back('error', 'The id can only have lowercase letters, numbers and dashes');
    const parsed = readCommunityForm(form);
    if (typeof parsed === 'string') return back('error', parsed, id);
    const { fields, accountIds } = parsed;

    const { data: accounts, error: accountsError } = await supabase
        .from('accounts')
        .select('account_id, community_id')
        .in('account_id', accountIds);
    if (accountsError) return back('error', accountsError.message, id);
    const missing = accountIds.filter((accountId) => !accounts.some((account) => account.account_id === accountId));
    if (missing.length > 0) return back('error', `No account has the id ${missing.join(', ')}`, id);
    const taken = accounts.find(({ community_id }) => community_id && community_id !== id);
    if (taken) return back('error', `${taken.account_id} already belongs to ${taken.community_id}`, id);

    if (isNew) {
        const { error } = await supabase.from('communities').insert({ id, ...fields });
        if (error) return back('error', error.code === '23505' ? `The id ${id} is already used` : error.message);
    } else {
        const { data, error } = await supabase.from('communities').update(fields).eq('id', id).select('id');
        if (error) return back('error', error.message, id);
        if (data.length === 0) return back('error', `No community has the id ${id}`);
    }

    const { data: current, error: currentError } = await supabase
        .from('accounts')
        .select('account_id')
        .eq('community_id', id);
    if (currentError) return back('error', currentError.message, id);
    const removed = current.map(({ account_id }) => account_id).filter((accountId) => !accountIds.includes(accountId));
    for (const [ids, community_id] of [
        [removed, null],
        [accountIds, id],
    ] as const) {
        if (ids.length === 0) continue;
        const { error } = await supabase.from('accounts').update({ community_id }).in('account_id', ids);
        if (error) return back('error', `The details were saved, but not the accounts: ${error.message}`, id);
    }
    return back('success', `${fields.name} saved. The API shows it within 20 minutes.`, id);
};
