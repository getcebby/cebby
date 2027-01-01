import { describe, expect, it } from 'vitest';
import { liveParts, whenNow, whenParts } from '../src/lib/when';

const whenLabel = (start: string, end?: string) => whenParts(start, end).join(' ');
const liveLabel = (start: string, end?: string) => liveParts(start, end).join(' ');

describe('when an event runs', () => {
    it('gives the start and the end', () => {
        expect(whenLabel('2026-12-29T05:00:00Z', '2026-12-29T09:00:00Z')).toBe('Tuesday, December 29, 1:00 to 5:00 PM');
        expect(whenLabel('2026-12-29T01:00:00Z', '2026-12-29T09:00:00Z')).toBe(
            'Tuesday, December 29, 9:00 AM to 5:00 PM',
        );
    });

    it('keeps a late night on the day it began', () => {
        expect(whenLabel('2026-12-29T13:00:00Z', '2026-12-29T18:00:00Z')).toBe(
            'Tuesday, December 29, 9:00 PM to 2:00 AM',
        );
    });

    it('names both days when an event runs over several', () => {
        expect(whenLabel('2027-01-29T08:00:00Z', '2027-01-31T10:00:00Z')).toBe(
            'Friday, January 29, 4:00 PM to Sunday, January 31, 6:00 PM',
        );
    });

    it('says only the start when the end is missing or wrong', () => {
        expect(whenLabel('2026-12-29T05:00:00Z')).toBe('Tuesday, December 29, 1:00 PM');
        expect(whenLabel('2026-12-29T05:00:00Z', '2026-12-29T05:00:00Z')).toBe('Tuesday, December 29, 1:00 PM');
    });

    it('says how long a running event has left', () => {
        expect(liveLabel('2026-12-29T05:00:00Z', '2026-12-29T09:00:00Z')).toBe('Happening now, until 5:00 PM');
        expect(liveLabel('2026-12-29T05:00:00Z')).toBe('Happening now');
    });
});

describe('when an event is, seen from now', () => {
    const at = (now: string, start = '2026-12-29T05:00:00Z', end: string | null = '2026-12-29T09:00:00Z') =>
        whenNow(start, end, Date.parse(now));

    it('says today before it starts, on the day in Cebu', () => {
        expect(at('2026-12-29T01:37:00Z')).toEqual({ state: 'today', tag: 'Today', words: ['1:00 to 5:00 PM'] });
        // 11:59 PM in Cebu the night before.
        expect(at('2026-12-28T15:59:00Z')).toMatchObject({ state: 'later', tag: null });
        expect(at('2026-12-28T16:00:00Z')).toMatchObject({ state: 'today' });
    });

    it('says happening now from the start to the end', () => {
        expect(at('2026-12-29T05:00:00Z')).toEqual({ state: 'live', tag: 'Happening now', words: ['until 5:00 PM'] });
        expect(at('2026-12-29T09:00:01Z')).toMatchObject({ state: 'over', words: ['This event is over.'] });
    });

    it('gives an event without an end four hours', () => {
        expect(at('2026-12-29T08:00:00Z', undefined, null)).toEqual({ state: 'live', tag: 'Happening now', words: [] });
        expect(at('2026-12-29T09:30:00Z', undefined, null).state).toBe('over');
    });
});
