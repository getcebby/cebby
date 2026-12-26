import type { APIRoute } from 'astro';
import { MAX_IDS } from '../../lib/saved-events';
import { supabase } from '../../lib/supabase';

export const prerender = false;

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });

/**
 * The current details of the events someone saved, by id. Nothing is kept: the
 * list stays in their browser. Same visibility as the event page, so an id
 * missing from the answer is an event Cebby no longer lists. A failure must
 * therefore never look like an empty answer.
 */
export const GET: APIRoute = async ({ url }) => {
    const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean);
    if (ids.length === 0 || ids.length > MAX_IDS || !ids.every((id) => /^\d{1,15}$/.test(id))) {
        return json({ error: `Give 1 to ${MAX_IDS} event ids` }, 400);
    }
    const { data, error } = await supabase
        .from('events')
        .select('id,slug,name,start_time,end_time,location,status')
        .in('id', ids.map(Number))
        .neq('status', 'hidden');
    if (error || !data) {
        console.error('Error loading saved events:', error);
        return json({ error: 'Could not load events' }, 503);
    }
    return json({ events: data });
};
