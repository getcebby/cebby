import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { refuseExternalCall } from '@service/core/supabase/shared/internal-call-db.ts';
import { resolveSyncAccount } from '@service/core/supabase/shared/sync-account.ts';
import { lookupAccountRow } from '@service/core/supabase/shared/sync-account-db.ts';
import { Account, IngestEvent } from '@service/core/supabase/shared/types.ts';
import {
    findOrCreateAccount,
    geocodeEventLocations,
    getEventsByIds,
    ingestEvents,
    storeCoverImages,
} from '@service/core/supabase/features/events/index.ts';
import { findingMetadata, type FindingRun } from '@service/core/supabase/shared/health-checks.ts';
import { recordServiceHealthEvent } from '@service/core/supabase/shared/service-health.ts';
import { listEventsForLumaPath } from '../_shared/lumautils.ts';
import { skipReason } from '../_shared/cebu-filter.ts';
import { LumaAccountDetails, LumaEvent } from '../_shared/types.ts';

async function buildIngestForCalendarEvent(
    event: LumaEvent,
): Promise<IngestEvent | null> {
    // Attribution flows from the event itself, not the account that discovered
    // it. So an event found via user/princejohn but presented by GOAB attributes
    // to GOAB. Hosted-by users are not presenter attribution.
    const presenters = event.presenters.length > 0 ? event.presenters : event.presenter ? [event.presenter] : [];
    if (presenters.length === 0) {
        console.warn(
            `[luma-cron] event ${event.api_id} has no Presented by attribution — ingesting without organizers`,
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
                `[luma-cron] event ${event.api_id} — could not persist presenter account ${presenter.api_id}`,
            );
            continue;
        }
        organizers.push({ account_id: presenter.api_id, role: 'presenter' });
    }
    if (presenters.length > 0 && organizers.length === 0) {
        console.warn(
            `[luma-cron] event ${event.api_id} — could not persist any presenter accounts`,
        );
        return null;
    }

    // Format derivation. Luma's location_type tells us directly: anything
    // non-'offline' is online (zoom/meet/teams/online). Hybrid not surfaced
    // by Luma — tag as in_person if physical address exists, online otherwise.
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
        // Luma is HTML-scraped via __NEXT_DATA__ — public_scrape tier.
        // Reserved for future tier upgrade if Luma gives us official API access.
        ingest_kind: 'public_scrape',
        raw: event as unknown,
        organizers,
    };
}

async function processCalendar(account: Account, run: FindingRun) {
    const { account_id } = account;

    // v2: accounts.discovery_path is a typed column (was account_details.path
    // pre-v2). Cast loosely until database.types.ts is regenerated against v2.
    const a = account as Account & { discovery_path?: string | null };
    const path = a.discovery_path;

    // account_details holds the log label and this account's import settings.
    const details = (account.account_details as LumaAccountDetails | null) ?? {};

    // Routing is mirrored by public.finding_targets() (migration 20261104020000); change both.
    if (!path) {
        console.warn(
            `[luma-cron] account ${account_id} has no discovery_path — skipping`,
        );
        return null;
    }
    run.line = 'finding';

    console.log(
        `[luma-cron] processing path "${path}" for account ${account_id}${details.label ? ` (${details.label})` : ''}`,
    );

    const { pageRead, events, readError } = await listEventsForLumaPath(path);
    run.pageRead = pageRead;
    run.readError = readError ?? null;
    console.log(
        `[luma-cron] retrieved ${events.length} future event(s) from path ${path}`,
    );

    const ingests: IngestEvent[] = [];
    for (const event of events) {
        const skipped = skipReason(event, details);
        if (skipped) {
            console.log(`[luma-cron] skipping ${event.url} — ${skipped}`);
            continue;
        }
        const ingest = await buildIngestForCalendarEvent(event);
        if (ingest) ingests.push(ingest);
    }

    const results = await ingestEvents(ingests);
    console.log(
        `[luma-cron] ingested ${results.length} for ${account_id}: ` +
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
    const denied = await refuseExternalCall(req, 'retrieve-and-sync-to-db-luma-events');
    if (denied) return denied;

    let account: Account | null = null;
    // Whether this account's listing page was read, for the status page's finding line.
    const run: FindingRun = { line: null, pageRead: null };
    try {
        // The body only names the account; the row itself comes from the database.
        const resolved = await resolveSyncAccount(await req.json().catch(() => null), 'luma', lookupAccountRow);
        if ('error' in resolved) {
            return new Response(JSON.stringify({ error: resolved.error }), {
                status: resolved.status,
                headers: { 'Content-Type': 'application/json' },
            });
        }
        account = resolved.account;
        const activeAccount = account;

        // Await synchronously. EdgeRuntime.waitUntil silently aborted the
        // background work when invoked from the orchestrator's fan-out — so
        // we make the function block until the actual scrape+ingest finishes.
        // Trade-off: response time = scrape time (5-30s for a busy calendar).
        // Acceptable for cron orchestration and gives reliable visibility.
        const results = await processCalendar(activeAccount, run);
        const ingested = Array.isArray(results) ? results.length : 0;
        await recordServiceHealthEvent({
            bucket: 'luma',
            source: 'retrieve-and-sync-to-db-luma-events',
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
            {
                headers: { 'Content-Type': 'application/json' },
            },
        );
    } catch (error) {
        console.error('[luma-cron] error processing calendar:', error);
        await recordServiceHealthEvent({
            bucket: 'luma',
            source: 'retrieve-and-sync-to-db-luma-events',
            status: 'error',
            severity: 'error',
            fingerprint: 'cron_account_failed',
            account_id: account?.account_id ?? null,
            message: error instanceof Error ? error.message : String(error),
            metadata: findingMetadata(run, { crashed: true, error }),
        });
        return new Response(
            JSON.stringify({
                error: error instanceof Error ? error.message : String(error),
            }),
            {
                status: 500,
                headers: { 'Content-Type': 'application/json' },
            },
        );
    }
});
