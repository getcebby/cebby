import { describe, expect, it } from 'vitest';
import { pastYear, startHere } from '../src/lib/first-event';
import type { EventFromDB } from '../src/types/database';

const now = Date.parse('2026-12-24T10:00:00+08:00');
const event = (id: number, start: string, fields: object = {}) =>
    ({
        id,
        name: `Event ${id}`,
        start_time: `${start}:00+08:00`,
        end_time: null,
        location: 'enspace Cebu',
        status: 'published',
        ...fields,
    }) as unknown as EventFromDB;

describe('startHere', () => {
    const ids = (events: EventFromDB[]) => startHere(events, now).map((e) => e.id);

    it('is the next three events to go to in person, soonest first', () => {
        const days = [5, 1, 3, 2].map((n) => event(n, `2027-01-0${n}T13:00`));
        expect(ids(days)).toEqual([1, 2, 3]);
    });

    it('leaves out what is online, cancelled or already running', () => {
        expect(
            ids([
                event(1, '2026-12-24T09:00'),
                event(2, '2026-12-26T09:00', { location: 'Online (Zoom)' }),
                event(3, '2026-12-27T09:00', { status: 'cancelled' }),
                event(4, '2026-12-28T09:00'),
            ]),
        ).toEqual([4]);
    });
});

describe('an online event with no place named', () => {
    const noPlace = { location: null, format: 'online' };

    it('is not one to go to in person', () => {
        expect(startHere([event(1, '2026-12-26T09:00', noPlace)], now)).toEqual([]);
    });

    it('counts as online in the past year', () => {
        const events = Array.from({ length: 20 }, (_, i) => event(i, '2026-05-02T13:00', i < 5 ? noPlace : {}));
        expect(pastYear(events)?.online).toBe(5);
    });
});

describe('pastYear', () => {
    // Fifteen Saturdays and ten Wednesdays, 1:00 PM in Cebu.
    const saturdays = Array.from({ length: 15 }, (_, i) =>
        event(i, new Date(Date.UTC(2026, 0, 3 + 7 * i)).toISOString().slice(0, 10) + 'T13:00'),
    );
    const wednesdays = Array.from({ length: 10 }, (_, i) =>
        event(50 + i, new Date(Date.UTC(2026, 0, 7 + 7 * i)).toISOString().slice(0, 10) + 'T13:00', {
            location: 'Online',
        }),
    );
    const lasting = (events: EventFromDB[], hours: number) =>
        events.map((e) => ({ ...e, end_time: new Date(Date.parse(e.start_time) + hours * 3_600_000).toISOString() }));

    it('counts the usual day and the online events', () => {
        expect(pastYear([...saturdays, ...wednesdays])).toMatchObject({
            total: 25,
            online: 10,
            day: { name: 'Saturday', count: 15 },
        });
    });

    it('goes by the day in Cebu, not the day in UTC', () => {
        const early = saturdays.map((e) => ({ ...e, start_time: e.start_time.replace('T13:00', 'T07:00') }));
        expect(pastYear([...early, ...wednesdays])?.day.name).toBe('Saturday');
    });

    it('says how long the middle half ran, whatever the odd three-day event does', () => {
        const events = [
            ...lasting(saturdays.slice(0, 8), 2),
            ...lasting(saturdays.slice(8), 4),
            ...lasting(wednesdays, 3),
        ];
        expect(pastYear([...events, ...lasting([event(99, '2026-05-01T09:00')], 58)])?.hours).toEqual([2, 4]);
    });

    it('says nothing about hours when few events have an end', () => {
        expect(pastYear([...saturdays, ...wednesdays])?.hours).toBe(null);
    });

    it('says nothing at all from a handful of events', () => {
        expect(pastYear(saturdays.slice(0, 5))).toBe(null);
    });
});
