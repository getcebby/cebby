import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { refuseExternalCall } from '@service/core/supabase/shared/internal-call-db.ts';
import { resolveSyncAccount } from '@service/core/supabase/shared/sync-account.ts';
import { lookupAccountRow } from '@service/core/supabase/shared/sync-account-db.ts';
import { Account, IngestEvent } from '@service/core/supabase/shared/types.ts';
import { eventFormat } from '@service/core/supabase/shared/event-format.ts';
import {
    findOrCreateAccount,
    geocodeEventLocations,
    getEventsByIds,
    ingestEvents,
    storeCoverImages,
} from '@service/core/supabase/features/events/index.ts';
import { findingMetadata, type FindingRun } from '@service/core/supabase/shared/health-checks.ts';
import { recordServiceHealthEvent } from '@service/core/supabase/shared/service-health.ts';
import { listEventsForMeetupGroup } from '../_shared/meetuputils.ts';
import { MeetupAccountDetails, MeetupEvent } from '../_shared/types.ts';

async function buildIngestForMeetupEvent(event: MeetupEvent): Promise<IngestEvent | null> {
    // Meetup groups are 1:1 organizers — the group itself IS the presenter.
    // No co-host concept on Meetup; the platform models a single owning group
    // per event, so organizers always has length 1.
    const account = await findOrCreateAccount({
        account_id: event.group.urlname,
        name: event.group.name,
        type: 'meetup',
        kind: 'meetup_group',
        primary_photo: event.group.avatar,
    });
    if (!account) {
        console.warn(
            `[meetup-cron] event ${event.meetup_id} — could not persist group account ${event.group.urlname}`,
        );
        return null;
    }

    // An event with no venue has the place "Online" by now. Meetup hybrid events
    // show a physical venue and are tagged in_person (closest match) — losing
    // the hybrid signal is acceptable until we surface a hybrid filter chip.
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
        // HTML scrape via __NEXT_DATA__ + Apollo cache — public_scrape tier.
        // Reserved for partnership upgrade if Meetup ever exposes an API for us.
        ingest_kind: 'public_scrape',
        raw: event as unknown,
        organizers: [{ account_id: account.account_id, role: 'presenter' }],
    };
}

async function processGroup(account: Account, run: FindingRun) {
    const { account_id } = account;

    // v2: accounts.discovery_path holds the meetup group urlname.
    const a = account as Account & { discovery_path?: string | null };
    const path = a.discovery_path;

    const details = (account.account_details as MeetupAccountDetails | null) ?? {};

    // Routing is mirrored by public.finding_targets() (migration 20261104020000); change both.
    if (!path) {
        console.warn(`[meetup-cron] account ${account_id} has no discovery_path — skipping`);
        return null;
    }
    run.line = 'finding';

    console.log(
        `[meetup-cron] processing group "${path}" for account ${account_id}${
            details.label ? ` (${details.label})` : ''
        }`,
    );

    const { pageRead, events, readError } = await listEventsForMeetupGroup(path);
    run.pageRead = pageRead;
    run.readError = readError ?? null;
    console.log(`[meetup-cron] retrieved ${events.length} future event(s) from group ${path}`);

    const ingests: IngestEvent[] = [];
    for (const event of events) {
        const ingest = await buildIngestForMeetupEvent(event);
        if (ingest) ingests.push(ingest);
    }

    const results = await ingestEvents(ingests);
    console.log(
        `[meetup-cron] ingested ${results.length} for ${account_id}: ` +
            `${results.filter((r) => r.is_new_event).length} new, ` +
            `${results.filter((r) => !r.is_new_event).length} matched/re-scraped, ` +
            `${results.filter((r) => r.became_canonical).length} became canonical`,
    );

    const eventRows = await getEventsByIds(results.map((r) => r.event_id));
    await storeCoverImages(eventRows);
    await geocodeEventLocations(eventRows);

    return results;
}

Deno.serve(async (req) => {
    // Internal callers only, checked before anything else (shared/internal-call.ts).
    const denied = await refuseExternalCall(req, 'retrieve-and-sync-to-db-meetup-events');
    if (denied) return denied;

    let account: Account | null = null;
    // Whether this account's group page was read, for the status page's finding line.
    const run: FindingRun = { line: null, pageRead: null };
    try {
        // The body only names the account; the row itself comes from the database.
        const resolved = await resolveSyncAccount(await req.json().catch(() => null), 'meetup', lookupAccountRow);
        if ('error' in resolved) {
            return new Response(JSON.stringify({ error: resolved.error }), {
                status: resolved.status,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        account = resolved.account;
        const activeAccount = account;

        // Await synchronously — same trade-off the Luma cron makes.
        // EdgeRuntime.waitUntil silently aborts when invoked from pg_net's
        // fan-out, so we block on the scrape+ingest. A busy group with 10
        // events takes ~15-25s (1.5s gap × per-event detail fetches);
        // acceptable for cron orchestration and gives clear status visibility.
        const results = await processGroup(activeAccount, run);
        const ingested = Array.isArray(results) ? results.length : 0;
        await recordServiceHealthEvent({
            bucket: 'meetup',
            source: 'retrieve-and-sync-to-db-meetup-events',
            status: Array.isArray(results) ? 'success' : 'warning',
            severity: Array.isArray(results) ? 'info' : 'warning',
            fingerprint: Array.isArray(results) ? 'account_processed' : 'account_skipped',
            account_id: activeAccount.account_id,
            message: `processed account ${activeAccount.account_id} (${ingested} event(s))`,
            metadata: { ingested, ...findingMetadata(run) },
        });

        return new Response(
            JSON.stringify({
                message: `processed account ${activeAccount.account_id} (${ingested} event(s))`,
                account_id: activeAccount.account_id,
                ingested,
            }),
            { headers: { 'Content-Type': 'application/json' } },
        );
    } catch (error) {
        console.error('[meetup-cron] error processing group:', error);
        await recordServiceHealthEvent({
            bucket: 'meetup',
            source: 'retrieve-and-sync-to-db-meetup-events',
            status: 'error',
            severity: 'error',
            fingerprint: 'cron_account_failed',
            account_id: account?.account_id ?? null,
            message: error instanceof Error ? error.message : String(error),
            metadata: findingMetadata(run, { crashed: true, error }),
        });
        return new Response(
            JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
        );
    }
});
