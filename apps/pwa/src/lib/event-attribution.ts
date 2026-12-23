/**
 * Helpers for resolving event attribution from the multi-source model
 * (event_organizers, event_source_links) — with graceful fallback to legacy
 * single-organizer fields (event.accounts, event.source) so events ingested
 * before the multi-org migration still render correctly.
 *
 * Use these instead of reading event.accounts / event.source directly in
 * components, so the day we drop the legacy columns nothing breaks at the
 * UI layer.
 */
import type { AccountsFromDB, EventFromDB, EventOrganizerRow, EventSourceLinkRow } from '../types/database';

export interface AttributedOrganizer {
    account_id: string;
    name: string;
    primary_photo: string | null;
    role: string;
    position: number;
    is_partner: boolean;
}

export interface AttributedSourceLink {
    /** Raw source slug — 'facebook' | 'luma' | 'meetup' | 'eventbrite' | … */
    source: string;
    /** Title-cased label suitable for display ("Luma", "Facebook", …). */
    display_name: string;
    /** External URL to this event on the source platform, when known. */
    url: string | null;
    /** True when this is the event's `primary_source_link_id` (canonical content). */
    is_canonical: boolean;
    /** Reliability tier of this source row, when available. */
    ingest_kind?: string | null;
    /** Last successful scrape/import timestamp for this source row. */
    scraped_at?: string | null;
}

const SOURCE_LABELS: Record<string, string> = {
    facebook: 'Facebook',
    luma: 'Luma',
    meetup: 'Meetup',
    eventbrite: 'Eventbrite',
    website: 'Website',
    manual: 'Manual',
};

function isPartnerAccount(account: AccountsFromDB | null): boolean {
    if (!account) return false;
    if (account.ingest_kind === 'partnership') return true;
    if (account.organizations?.verified_at) return true;

    return account.organizations?.accounts?.some((peer) => peer.ingest_kind === 'partnership') ?? false;
}

/** Luma's stock picture for a page without its own isn't a logo. */
const isLogo = (url: string | null | undefined) => !!url && !url.includes('/avatars-default/');

/** The account's logo, or that of the same community's account on another site. */
function logoFor(account: AccountsFromDB): string | null {
    const photos = [
        account.primary_photo,
        ...(account.organizations?.accounts ?? []).map((peer) => peer.primary_photo),
    ];
    return photos.find(isLogo) ?? null;
}

function labelForSource(source: string): string {
    const lower = source.toLowerCase();
    if (SOURCE_LABELS[lower]) return SOURCE_LABELS[lower];
    // Fallback: title-case unknown sources so we never render raw slugs.
    return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function organizerRowToAttributed(row: EventOrganizerRow): AttributedOrganizer | null {
    if (!row.accounts || !row.accounts.name) return null;
    return {
        account_id: String(row.accounts.account_id ?? row.accounts.id ?? ''),
        name: row.accounts.name,
        primary_photo: logoFor(row.accounts),
        role: row.role,
        position: row.position,
        is_partner: isPartnerAccount(row.accounts),
    };
}

function legacyAccountToAttributed(account: AccountsFromDB): AttributedOrganizer {
    return {
        account_id: String(account.account_id ?? account.id ?? ''),
        name: account.name,
        primary_photo: logoFor(account),
        role: 'presenter',
        position: 0,
        is_partner: isPartnerAccount(account),
    };
}

/**
 * All "Presented by" organizers for the event, sorted by source position.
 * Falls back to the legacy single account relation when needed.
 */
export function getOrganizers(event: EventFromDB): AttributedOrganizer[] {
    if (event.organizers && event.organizers.length > 0) {
        return [...event.organizers]
            .sort((a, b) => a.position - b.position)
            .map(organizerRowToAttributed)
            .filter((o): o is AttributedOrganizer => o !== null);
    }
    if (event.accounts) return [legacyAccountToAttributed(event.accounts)];
    return [];
}

/**
 * The primary "Presented by" organizer for compact contexts. Returns null when
 * the event has no organizer attribution at all.
 */
export function getPrimaryOrganizer(event: EventFromDB): AttributedOrganizer | null {
    return getOrganizers(event)[0] ?? null;
}

/**
 * Co-presenters — additional organizing bodies (PizzaPy + JSCebu + AWSUG joint
 * event case). Empty for events with a single organizer or legacy-only data.
 */
export function getCoOrganizers(event: EventFromDB): AttributedOrganizer[] {
    return getOrganizers(event).slice(1);
}

/**
 * All known platform-presences of the event ("Presented by Luma · also on
 * Facebook · also on Meetup"). Falls back to a single synthesized link from
 * the legacy `event.source`/`event.ticket_url` for events that haven't been
 * re-ingested through the multi-source pipeline yet.
 */
export function getSourceLinks(event: EventFromDB): AttributedSourceLink[] {
    if (event.source_links && event.source_links.length > 0) {
        const primaryId = event.primary_source_link_id;
        const seen = new Set<string>();
        return (
            event.source_links
                .filter((link): link is EventSourceLinkRow => !!link?.source)
                .map((link) => ({
                    source: link.source,
                    display_name: labelForSource(link.source),
                    url: link.url,
                    is_canonical: primaryId != null && link.id === primaryId,
                    ingest_kind: link.ingest_kind ?? null,
                    scraped_at: link.scraped_at ?? null,
                }))
                // Canonical first, then the rest in insertion order.
                .sort((a, b) => Number(b.is_canonical) - Number(a.is_canonical))
                .filter((link) => {
                    if (seen.has(link.source)) return false;
                    seen.add(link.source);
                    return true;
                })
        );
    }

    // Legacy: synthesize one link from the event's flat source/ticket_url fields.
    if (event.source) {
        return [
            {
                source: event.source,
                display_name: labelForSource(event.source),
                url: event.ticket_url ?? null,
                is_canonical: true,
                ingest_kind: null,
                scraped_at: null,
            },
        ];
    }
    return [];
}

/**
 * Convenience: which source is the canonical content source for this event?
 * Useful for the "Presented by … via Luma" header pattern.
 */
export function getCanonicalSource(event: EventFromDB): AttributedSourceLink | null {
    const links = getSourceLinks(event);
    return links.find((l) => l.is_canonical) ?? links[0] ?? null;
}

/** Non-canonical source links — for "also on …" rendering. */
export function getSecondarySourceLinks(event: EventFromDB): AttributedSourceLink[] {
    return getSourceLinks(event).filter((l) => !l.is_canonical);
}
