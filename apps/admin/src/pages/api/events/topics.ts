import type { APIRoute } from 'astro';
import { supabase } from '../../../lib/supabase';
import { approvalChanges, type Approval, topicChanges, type TopicRow } from '../../../lib/event-topics';

export const prerender = false;

const back = (flash: 'error' | 'success', msg: string) => `/weekly-email?flash=${flash}&msg=${encodeURIComponent(msg)}`;

/**
 * Saves the topics form on /weekly-email. Form fields: event_id (each event listed), topic ("eventId:tagId",
 * each tick), title (each event's title, in the order of event_id), and these with an event id for each tick or
 * mark: approve (may be emailed without a topic), approve_title (may be emailed with the title shown), outdated
 * (listed without a topic, as "title changed").
 */
export const POST: APIRoute = async ({ request, redirect }) => {
    let formData: FormData;
    try {
        formData = await request.formData();
    } catch {
        return redirect(back('error', 'Invalid form data'), 303);
    }
    const shown = formData.getAll('event_id').map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    const titles = formData.getAll('title').map(String);
    if (titles.length !== shown.length) return redirect(back('error', 'Reload the page and try again'), 303);
    if (shown.length === 0) return redirect(back('error', 'No events to save'), 303);

    const [{ data: current, error: topicsError }, { data: approved, error: approvedError }] = await Promise.all([
        supabase
            .from('event_tags')
            .select('event_id, tag_id, tags!inner(kind, is_canonical)')
            .in('event_id', shown)
            .eq('source', 'manual')
            .eq('tags.kind', 'topic'),
        supabase.from('event_alert_approved_events').select('event_id, title, without_topic').in('event_id', shown),
    ]);
    const readError = topicsError ?? approvedError;
    if (readError) return redirect(back('error', readError.message), 303);

    const values = (name: string) => formData.getAll(name).map(String);
    const picked = values('topic');
    const before = (current ?? []) as unknown as (TopicRow & { tags: { is_canonical: boolean } })[];
    const { add, remove } = topicChanges(
        shown,
        picked,
        before.map(({ event_id, tag_id }) => ({ event_id, tag_id })),
    );
    const approvals = approvalChanges(
        {
            shown: shown.map((event_id, i) => ({ event_id, title: titles[i]! })),
            picked,
            withoutTopic: values('approve'),
            newTitle: values('approve_title'),
            outdated: values('outdated'),
        },
        before.filter((row) => row.tags.is_canonical).map((row) => row.event_id),
        (approved ?? []) as Approval[],
    );
    // Taken back first, so an error further on can't leave an event approved that shouldn't be.
    if (approvals.remove.length > 0) {
        const { error } = await supabase.from('event_alert_approved_events').delete().in('event_id', approvals.remove);
        if (error) return redirect(back('error', error.message), 303);
    }
    if (add.length > 0) {
        // An automatic tag a person agrees with becomes theirs.
        const { error } = await supabase
            .from('event_tags')
            .upsert(add.map((row) => ({ ...row, source: 'manual', confidence: null })), { onConflict: 'event_id,tag_id' });
        if (error) return redirect(back('error', error.message), 303);
    }
    for (const row of remove) {
        const { error } = await supabase.from('event_tags').delete().match(row);
        if (error) return redirect(back('error', error.message), 303);
    }
    if (approvals.add.length > 0) {
        const { error } = await supabase
            .from('event_alert_approved_events')
            .upsert(approvals.add.map((row) => ({ ...row, approved_at: new Date().toISOString() })), { onConflict: 'event_id' });
        if (error) return redirect(back('error', error.message), 303);
    }
    return redirect(
        back(
            'success',
            `Saved: ${add.length} topics added, ${remove.length} removed. ` +
                `Events: ${approvals.add.length} approved, ${approvals.remove.length} no longer.`,
        ),
        303,
    );
};
