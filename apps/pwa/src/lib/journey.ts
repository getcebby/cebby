import type { EventFromDB } from '../types/database';
import type { EventsFeed } from './events-feed';

/** The homepage's events in the order the visitor travels to them. */
export function journeyEvents(feed: Pick<EventsFeed, 'events' | 'allUpcomingEvents'>): EventFromDB[] {
    // The feed lists featured events first within each period. Time only runs
    // forward here, so put them back in order.
    const start = (event: EventFromDB) => new Date(event.start_time).getTime();
    return [...feed.events.happening, ...feed.allUpcomingEvents.toSorted((a, b) => start(a) - start(b))].filter(
        (event) => event.status !== 'cancelled',
    );
}

/**
 * The Events page's order: by date, with the next featured event moved to the
 * top, where the large poster is.
 */
export function agendaEvents(events: EventFromDB[]): EventFromDB[] {
    const byDate = events.toSorted((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
    const lead = byDate.find((event) => event.is_featured && event.status === 'published');
    return lead ? [lead, ...byDate.filter((event) => event !== lead)] : byDate;
}
