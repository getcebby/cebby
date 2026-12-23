import { describe, expect, it } from 'vitest';
import { liveParts, whenParts } from '../src/lib/when';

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
