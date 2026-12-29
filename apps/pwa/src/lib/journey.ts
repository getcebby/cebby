import type { EventFromDB } from '../types/database';
import type { EventsFeed } from './events-feed';
import type { EventState } from './when';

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

/** How many of today's events the top of the homepage names. */
export const HERO_EVENTS = 2;

/**
 * The words at the top of the homepage. Today's events are listed between the
 * two, so the text counts only what that list leaves out.
 * `unlisted` is how many later events have no stop of their own on the page.
 */
export function heroCopy(states: EventState[], unlisted = 0): { title: string; text: string } {
    const count = (state: EventState) => states.filter((s) => s === state).length;
    const near = count('live') + count('today');
    const ahead = count('later') + unlisted;
    const travel = 'Scroll to travel to each one, under the sky it will have.';
    if (near === 0) {
        return ahead === 0
            ? {
                  title: 'A quiet sky over Cebu tech',
                  text: 'Nothing is announced right now. Get the calendar and the next event will find you.',
              }
            : {
                  title: "See what's coming in Cebu tech",
                  text: `${ahead} ${ahead === 1 ? 'event is' : 'events are'} ahead. ${travel}`,
              };
    }
    // A running event says so itself, next to its time.
    const title = 'Today in Cebu tech';
    const extra = Math.max(0, near - HERO_EVENTS);
    if (extra > 0)
        return { title, text: `${extra} more today${ahead > 0 ? `, and ${ahead} ahead` : ''}. Scroll to see them.` };
    if (ahead === 0) return { title, text: 'Nothing else is announced yet.' };
    return {
        title,
        text: `${ahead} more ${ahead === 1 ? 'is' : 'are'} ahead. Scroll to see ${ahead === 1 ? 'it' : 'them'}.`,
    };
}
