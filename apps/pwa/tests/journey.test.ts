import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agendaEvents, heroCopy, journeyEvents } from '../src/lib/journey';
import type { EventFromDB } from '../src/types/database';
import { groupEventsByPeriod } from '../src/utils/events';

const event = (id: number, startTime: string, featured = false) =>
    ({
        id,
        name: `Event ${id}`,
        start_time: startTime,
        end_time: null,
        is_featured: featured,
    }) as unknown as EventFromDB;

describe('journeyEvents', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        // Monday 2026-10-19, 10:00 in Manila.
        vi.setSystemTime(new Date('2026-10-19T02:00:00Z'));
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('never travels back in time for a featured event', () => {
        // The feed puts featured events first within a period, which suits a
        // list. In the journey it would visit Friday before Wednesday.
        const events = groupEventsByPeriod([event(1, '2026-10-21T02:00:00Z'), event(2, '2026-10-23T02:00:00Z', true)]);

        expect(journeyEvents({ events, allUpcomingEvents: events.thisWeek }).map((e) => e.id)).toEqual([1, 2]);
    });

    it('starts with what is happening now', () => {
        const events = groupEventsByPeriod([event(1, '2026-10-19T03:00:00Z', true), event(2, '2026-10-19T01:00:00Z')]);

        expect(journeyEvents({ events, allUpcomingEvents: events.today }).map((e) => e.id)).toEqual([2, 1]);
    });
});
describe('agendaEvents', () => {
    const [wed, thu, fri] = ['2026-10-21T02:00:00Z', '2026-10-22T02:00:00Z', '2026-10-23T02:00:00Z'];
    const live = (id: number, start: string, featured = false) =>
        ({ ...event(id, start, featured), status: 'published' }) as EventFromDB;
    const ids = (events: EventFromDB[]) => agendaEvents(events).map((e) => e.id);

    it('goes by date when nothing is featured', () => {
        expect(ids([live(3, fri), live(1, wed), live(2, thu)])).toEqual([1, 2, 3]);
    });

    it('puts only the next featured event on top', () => {
        expect(ids([live(1, wed), live(2, thu, true), live(3, fri, true)])).toEqual([2, 1, 3]);
    });

    it('leaves a cancelled featured event in its place', () => {
        const off = { ...live(2, thu, true), status: 'cancelled' } as EventFromDB;
        expect(ids([live(1, wed), off])).toEqual([1, 2]);
    });
});

it('leaves cancelled events out of the homepage', () => {
    const on = { id: 1, start_time: '2026-12-29T05:00:00Z', status: 'published' } as unknown as EventFromDB;
    const off = { id: 2, start_time: '2026-12-28T05:00:00Z', status: 'cancelled' } as unknown as EventFromDB;
    const feed = { events: { happening: [{ ...off, id: 3 }] }, allUpcomingEvents: [off, on] } as never;
    expect(journeyEvents(feed).map((event) => event.id)).toEqual([1]);
});

describe('the top of the homepage', () => {
    it('names today and counts only the rest as ahead', () => {
        expect(heroCopy(['today', 'later', 'later', 'later', 'later'])).toEqual({
            title: 'Today in Cebu tech',
            text: '4 more are ahead. Scroll to travel to each one, under the sky it will have.',
        });
    });

    it('says when something is on', () => {
        expect(heroCopy(['live', 'today', 'later']).title).toBe('Happening now in Cebu tech');
        expect(heroCopy(['live']).text).toBe('Nothing else is announced yet.');
    });

    it('counts what the list leaves out', () => {
        expect(heroCopy(['live', 'today', 'today', 'today', 'today', 'later'], 2).text).toMatch(
            /^3 more today, and 3 ahead\./,
        );
    });

    it('goes back to what is coming once today is over', () => {
        expect(heroCopy(['over', 'later']).text).toMatch(/^1 event is ahead\./);
        expect(heroCopy(['over']).title).toBe('A quiet sky over Cebu tech');
    });
});
