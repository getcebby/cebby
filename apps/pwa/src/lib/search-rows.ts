/** Search results as list rows, split into what you can still go to and what is over. */
import type { EventDocument } from './typesense';
import { dayStart } from './day-grid';
import { endsAt, type RowEvent } from './event-row';
import { dayNumber } from './sky';

const iso = (seconds?: number | null) => (seconds ? new Date(seconds * 1000).toISOString() : null);

export function toRow(doc: EventDocument): RowEvent {
    return {
        id: doc.id,
        slug: doc.slug,
        name: doc.name,
        start_time: iso(doc.start_time),
        end_time: iso((doc as { end_time?: number }).end_time),
        location: doc.location,
        is_online: (doc as { is_online?: boolean }).is_online,
        cover_photo: doc.cover_photo,
    };
}

/** Both lists keep the search's own order, best match first. */
export function splitRows<T extends RowEvent>(rows: T[], now = Date.now()): { ahead: T[]; over: T[] } {
    // A row without a date can't be over. A save from before the redesign has no
    // end_time at all, so it stays until its day in Cebu ends.
    const isOver = (row: T) =>
        (row.end_time === undefined && row.start_time
            ? dayStart(dayNumber(Date.parse(row.start_time)) + 1)
            : endsAt(row)) < now;
    return { ahead: rows.filter((row) => !isOver(row)), over: rows.filter(isOver) };
}
