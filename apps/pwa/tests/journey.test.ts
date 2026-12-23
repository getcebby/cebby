import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { journeyEvents } from '../src/lib/journey';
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
