/** The facts on "Your first event", from the events themselves so they stay true. */
import type { EventFromDB } from '../types/database';
import { isOnline } from './event-row';

type PastEvent = Pick<EventFromDB, 'start_time' | 'end_time' | 'location'> & { format?: string | null };

/** Database rows say it in `format`; `is_online` is what search calls it. */
const online = ({ location, format }: Pick<PastEvent, 'location' | 'format'>) =>
    isOnline({ location, is_online: format === 'online' });

/** The next few events someone could walk into. */
export function startHere(events: EventFromDB[], now = Date.now()): EventFromDB[] {
    return events
        .filter((event) => event.status === 'published' && Date.parse(event.start_time) > now && !online(event))
        .sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time))
        .slice(0, 3);
}

const ENOUGH = 20;
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', weekday: 'long' });

/** What the past year's events were like, or null when there are too few to say. */
export function pastYear(events: PastEvent[]) {
    if (events.length < ENOUGH) return null;

    const days = new Map<string, number>();
    for (const event of events) {
        const name = weekday.format(Date.parse(event.start_time));
        days.set(name, (days.get(name) ?? 0) + 1);
    }
    const [name, count] = [...days].sort((a, b) => b[1] - a[1])[0];

    const lengths = events
        .map((event) => (event.end_time ? (Date.parse(event.end_time) - Date.parse(event.start_time)) / 3_600_000 : 0))
        .filter((hours) => hours > 0)
        .sort((a, b) => a - b);
    const at = (part: number) => Math.max(1, Math.round(lengths[Math.floor((lengths.length - 1) * part)]));

    return {
        total: events.length,
        online: events.filter(online).length,
        day: { name, count },
        /** From and to, for the middle half of them. */
        hours: lengths.length < ENOUGH ? null : ([at(0.25), at(0.75)] as [number, number]),
    };
}
