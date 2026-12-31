import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { refuseExternalCall } from '@service/core/supabase/shared/internal-call-db.ts';
import { handleLinkCheck } from '@service/core/supabase/shared/link-check-endpoint.ts';
import { IngestEvent } from '@service/core/supabase/shared/types.ts';
import { eventFormat } from '@service/core/supabase/shared/event-format.ts';
import {
    findOrCreateAccount,
    geocodeEventLocations,
    getEventsByIds,
    ingestEvents,
    storeCoverImages,
} from '@service/core/supabase/features/events/index.ts';
import { fetchMeetupEvent, probeMeetupEventPage } from '../_shared/meetuputils.ts';
import { MeetupEvent } from '../_shared/types.ts';

async function buildIngest(event: MeetupEvent): Promise<IngestEvent | null> {
    // Single-organizer per Meetup event — the group is the presenter.
    const account = await findOrCreateAccount({
        account_id: event.group.urlname,
        name: event.group.name,
        type: 'meetup',
        kind: 'meetup_group',
        primary_photo: event.group.avatar,
    });
    if (!account) {
        console.warn(`[meetup-scraper] event ${event.meetup_id} — could not persist group account`);
        return null;
    }

    const format = eventFormat({ place: event.location });

    return {
        name: event.name,
        description: event.description,
        start_time: event.start_time,
        end_time: event.end_time,
        timezone: event.timezone,
        format,
        location: event.location,
        location_details: event.location_details,
        city: event.venue?.city ?? event.group.city ?? null,
        region: null,
        country: null,
        cover_photo: event.cover_photo,
        source: 'meetup',
        source_id: event.meetup_id,
        source_url: event.url,
        ingest_kind: 'public_scrape',
        raw: event as unknown,
        organizers: [{ account_id: account.account_id, role: 'presenter' }],
    };
}

async function processEvent({ url }: { url: string }) {
    if (!url) throw new Error('URL is required');

    const event = await fetchMeetupEvent(url);
    if (!event) {
        console.warn(`[meetup-scraper] no event found at ${url}`);
        return null;
    }
    console.log(
        `[meetup-scraper] scraped: ${event.name} (${event.meetup_id}) — group=${event.group.name} (${event.group.urlname})`,
    );

    const ingest = await buildIngest(event);
    if (!ingest) return null;

    const results = await ingestEvents([ingest]);
    if (results.length === 0) {
        console.error('[meetup-scraper] ingest returned no result');
        return null;
    }
    const result = results[0];
    console.log(
        `[meetup-scraper] event_id=${result.event_id} new=${result.is_new_event} ` +
            `canonical=${result.became_canonical} score=${result.match_score ?? 'n/a'}`,
    );

    const eventRows = await getEventsByIds([result.event_id]);
    await storeCoverImages(eventRows);
    await geocodeEventLocations(eventRows);

    return result;
}

Deno.serve(async (req) => {
    // Internal callers only, checked before anything else (shared/internal-call.ts).
    const denied = await refuseExternalCall(req, 'meetup-scraper');
    if (denied) return denied;

    if (req.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }

    try {
        const body = await req.json();

        // Hourly link check (pg_cron): reads the database's own sample events, saves nothing.
        if (body?.mode === 'check') {
            return await handleLinkCheck('meetup', probeMeetupEventPage);
        }

        const { url } = body;
        console.log('[meetup-scraper] url:', url);

        const result = await processEvent({ url });
        if (!result) {
            return new Response(JSON.stringify({ error: 'No Meetup event was processed' }), {
                status: 404,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        return new Response(JSON.stringify({ message: 'Event processed', result }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (error) {
        console.error('[meetup-scraper] error processing event:', error);
        return new Response(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
        );
    }
});
