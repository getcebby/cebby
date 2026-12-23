import type { EventFromDB } from '../types/database';
import type { EventsFeed } from './events-feed';

/** The homepage's events in the order the visitor travels to them. */
export function journeyEvents(feed: Pick<EventsFeed, 'events' | 'allUpcomingEvents'>): EventFromDB[] {
    // The feed lists featured events first within each period. Time only runs
    // forward here, so put them back in order.
    const start = (event: EventFromDB) => new Date(event.start_time).getTime();
    return [...feed.events.happening, ...feed.allUpcomingEvents.toSorted((a, b) => start(a) - start(b))];
}
