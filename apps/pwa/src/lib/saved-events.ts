/**
 * Saved events live in the visitor's browser as they were when saved. This
 * brings them up to date with what Cebby knows now. No DOM in here.
 */
import type { RowEvent } from './event-row';

/** Not a database status: Cebby no longer lists the event. */
export const UNLISTED = 'unlisted';

/** The most events one request can ask about. */
export const MAX_IDS = 100;

/** The ids to ask about: whole numbers only, the latest saves first. */
export function idsToCheck(saved: RowEvent[]): string[] {
    const ids = saved.map((event) => String(event.id)).filter((id) => /^\d{1,15}$/.test(id));
    return [...new Set(ids.reverse())].slice(0, MAX_IDS);
}

/** What can change after saving. The cover stays, since it is kept on the device for offline. */
const FIELDS = ['slug', 'name', 'start_time', 'end_time', 'location', 'status'] as const;

/**
 * `asked` are the ids the server was asked about, so an event it didn't return
 * is one Cebby no longer lists. That event stays, marked, because the visitor
 * saved it. Returns `saved` itself when nothing changed.
 */
export function refreshSaved<T extends RowEvent>(saved: T[], asked: string[], latest: RowEvent[]): T[] {
    const known = new Map(latest.map((event) => [String(event.id), event]));
    const wasAsked = new Set(asked);
    let changed = false;
    const next = saved.map((event) => {
        const id = String(event.id);
        if (!wasAsked.has(id)) return event;
        const now = known.get(id);
        const fresh = now
            ? { ...event, ...Object.fromEntries(FIELDS.map((key) => [key, now[key] ?? null])) }
            : { ...event, status: UNLISTED };
        if (FIELDS.every((key) => fresh[key] === event[key])) return event;
        changed = true;
        return fresh;
    });
    return changed ? next : saved;
}

/** Why a saved event is not something to go to any more, if it isn't. */
export function offLabel(event: Pick<RowEvent, 'status'>): string | null {
    if (event.status === 'cancelled') return 'Cancelled';
    if (event.status === UNLISTED) return 'No longer listed on Cebby';
    return null;
}
