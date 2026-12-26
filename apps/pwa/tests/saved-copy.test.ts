import { describe, expect, it } from 'vitest';
import { detailsVersion } from '../src/lib/details-version';
import { nextStep, readCopy, savedNote } from '../src/lib/saved-copy';

const event = {
    id: 1,
    name: 'Cebu JS',
    start_time: '2026-12-28T10:00:00+00:00',
    end_time: null,
    location: 'IT Park',
    status: 'published',
};

describe('detailsVersion', () => {
    const version = detailsVersion([event]);

    it('changes when the time, place, name or status changes', () => {
        for (const change of [
            { start_time: '2026-12-28T11:00:00+00:00' },
            { location: 'Ayala' },
            { name: 'Cebu JS 2' },
            { status: 'cancelled' },
        ]) {
            expect(detailsVersion([{ ...event, ...change }])).not.toBe(version);
        }
    });

    it('stays the same for another order, date format, or field nobody sees', () => {
        const other = { ...event, id: 2 };
        expect(detailsVersion([event, other])).toBe(detailsVersion([other, event]));
        expect(detailsVersion([{ ...event, start_time: '2026-12-28T10:00:00Z' }])).toBe(version);
        expect(detailsVersion([{ ...event, scraped_at: 'now' } as typeof event])).toBe(version);
    });
});

describe('nextStep', () => {
    const mine = { renderedAt: 1_000_000, version: 'a' };
    const minutes = (n: number) => mine.renderedAt + n * 60_000;

    it('waits until the latest page is here', () => {
        expect(nextStep(mine, mine, false)).toBe('wait');
    });

    it('shows a change at once, or says so to someone already using the page', () => {
        const changed = { renderedAt: minutes(1), version: 'b' };
        expect(nextStep(mine, changed, false)).toBe('swap');
        expect(nextStep(mine, changed, true)).toBe('tell-updated');
    });

    it('says nothing when the details are the same', () => {
        expect(nextStep(mine, { renderedAt: minutes(60), version: 'a' }, true)).toBe('done');
        expect(nextStep(mine, { renderedAt: minutes(1), version: 'a' }, false)).toBe('done');
        expect(nextStep(mine, { renderedAt: minutes(60), version: 'a' }, false)).toBe('swap');
    });

    it('does the same for an event that was removed', () => {
        expect(nextStep(mine, undefined, false)).toBe('swap');
        expect(nextStep(mine, undefined, true)).toBe('tell-removed');
    });
});

it('reads a saved page, and takes an empty redirect as newer', () => {
    const html = '<meta name="rendered-at" content="5"><meta name="details-version" content="x1">';
    expect(readCopy(html)).toEqual({ renderedAt: 5, version: 'x1' });
    expect(readCopy('').renderedAt).toBe(Infinity);
});

it('says when the page was saved, in Cebu time', () => {
    const saved = Date.parse('2026-12-20T03:00:00Z');
    expect(savedNote(saved, saved + 5 * 86_400_000)).toBe("You're offline. Saved Dec 20. Details may have changed.");
    expect(savedNote(saved, saved + 3_600_000)).toBe(
        "You're offline. Saved today at 11:00\u00a0AM. Details may have changed.",
    );
});
