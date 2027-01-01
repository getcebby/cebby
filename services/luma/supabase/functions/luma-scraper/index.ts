import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { refuseExternalCall } from '@service/core/supabase/shared/internal-call-db.ts';
import {
    findOrCreateAccount,
    geocodeEventLocations,
    getEventsByIds,
    ingestEvents,
    storeCoverImages,
} from '@service/core/supabase/features/events/index.ts';
import { handleLinkCheck } from '@service/core/supabase/shared/link-check-endpoint.ts';
import { IngestEvent } from '@service/core/supabase/shared/types.ts';
import { fetchLumaEvent, probeLumaEventPage } from '../_shared/lumautils.ts';
import { LumaEvent } from '../_shared/types.ts';

async function buildIngest(event: LumaEvent): Promise<IngestEvent | null> {
    // Cebby attributes events to Luma's "Presented by" entities. Hosted-by
    // users are separate metadata and must not be copied into organizers.
    const presenters = event.presenters.length > 0 ? event.presenters : event.presenter ? [event.presenter] : [];
    if (presenters.length === 0) {
        console.warn(
            `[luma-scraper] event ${event.api_id} has no Presented by attribution — ingesting without organizers`,
        );
    }

    const organizers = [];
    for (const presenter of presenters) {
        const account = await findOrCreateAccount({
            account_id: presenter.api_id,
            name: presenter.name,
            type: 'luma',
            kind: presenter.kind,
            primary_photo: presenter.avatar,
        });
        if (!account) {
            console.warn(
                `[luma-scraper] event ${event.api_id} — could not persist presenter account ${presenter.api_id}`,
            );
            continue;
        }
        organizers.push({ account_id: presenter.api_id, role: 'presenter' });
    }
    if (presenters.length > 0 && organizers.length === 0) {
        console.warn(
            `[luma-scraper] event ${event.api_id} — could not persist any presenter accounts`,
        );
        return null;
    }

    const format: 'in_person' | 'online' = event.location_type && event.location_type !== 'offline'
        ? 'online'
        : 'in_person';

    return {
        name: event.name,
        description: event.description,
        start_time: event.start_time,
        end_time: event.end_time,
        timezone: event.timezone,
        format,
        location: event.location,
        location_details: event.location_details,
        city: event.city,
        region: event.region,
        country: event.country,
        cover_photo: event.cover_photo,
        source: 'luma',
        source_id: event.api_id,
        source_url: event.url,
        ingest_kind: 'public_scrape',
        raw: event as unknown,
        organizers,
    };
}

async function processEvent({ url }: { url: string }) {
    if (!url) {
        throw new Error('URL is required');
    }

    const event = await fetchLumaEvent(url);
    if (!event) {
        // Throw with a specific reason — admin shows it verbatim. Most common
        // cause is the URL doesn't actually point at a Luma event page (a
        // calendar landing page, a profile, a redirect to lu.ma's homepage).
        throw new Error(
            `No event found at ${url}. ` +
                `Check that the URL is a real Luma event page (lu.ma/<slug>) ` +
                `and not a calendar / user / discover page.`,
        );
    }
    console.log(
        `[luma-scraper] scraped: ${event.name} (${event.api_id}) — ` +
            `presenters=${event.presenters.map((p) => p.name).join(', ') || '(none)'} hosts=${event.hosts.length}`,
    );

    const ingest = await buildIngest(event);
    if (!ingest) {
        throw new Error(
            `Event "${event.name}" has no Presented-by attribution ` +
                `(${event.presenters.length} presenter(s), ${event.hosts.length} host(s)). ` +
                `Cebby attributes events to non-personal Luma calendars; personal calendars are skipped.`,
        );
    }

    const results = await ingestEvents([ingest]);
    if (results.length === 0) {
        console.error('[luma-scraper] ingest returned no result');
        return null;
    }
    const result = results[0];
    console.log(
        `[luma-scraper] event_id=${result.event_id} new=${result.is_new_event} ` +
            `canonical=${result.became_canonical} score=${result.match_score ?? 'n/a'}`,
    );

    const eventRows = await getEventsByIds([result.event_id]);
    await storeCoverImages(eventRows);
    await geocodeEventLocations(eventRows);

    return result;
}

Deno.serve(async (req) => {
    // Internal callers only, checked before anything else (shared/internal-call.ts).
    const denied = await refuseExternalCall(req, 'luma-scraper');
    if (denied) return denied;

    if (req.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
    }

    try {
        const body = await req.json();

        // Hourly link check (pg_cron): reads the database's own sample events, saves nothing.
        if (body?.mode === 'check') {
            return await handleLinkCheck('luma', probeLumaEventPage);
        }

        const { url } = body;
        console.log('[luma-scraper] url:', url);

        // Synchronous so admin / one-shot callers get the IngestResult back
        // and can redirect straight to the new event. processEvent already
        // returns null for "page found but no event" / "no presenters"
        // cases; the caller treats null as a soft failure with context.
        const result = await processEvent({ url });
        return new Response(JSON.stringify({ message: 'Event processed', result }), {
            headers: { 'Content-Type': 'application/json' },
        });
    } catch (error) {
        console.error('[luma-scraper] error processing event:', error);
        return new Response(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
        );
    }
});
