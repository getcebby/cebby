/**
 * A short code that changes when what a page says about its events changes.
 * A page saved on someone's device compares its own with the latest page's
 * (scripts/fresh-page.ts), so only what people act on belongs in it: not when
 * we last checked the source, or wording that moves with the clock.
 */
interface Details {
    id: number | string;
    name?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    location?: string | null;
    status?: string | null;
    description?: string | null;
}

const time = (value?: string | null) => (value ? Date.parse(value) : null);

export function detailsVersion(events: Details[], { description = false } = {}): string {
    const text = JSON.stringify(
        events
            .map((e) => [
                String(e.id),
                e.name ?? null,
                time(e.start_time),
                time(e.end_time),
                e.location ?? null,
                e.status ?? null,
                description ? (e.description ?? null) : null,
            ])
            .sort((a, b) => (a[0]! < b[0]! ? -1 : 1)),
    );
    // FNV-1a: small, and the same on every server.
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(36);
}
