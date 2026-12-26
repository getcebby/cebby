import { describe, expect, it } from 'vitest';
import { idsToCheck, MAX_IDS, offLabel, refreshSaved, UNLISTED } from '../src/lib/saved-events';

const saved = {
    id: '1',
    slug: 'cebu-js--1',
    name: 'Cebu JS',
    cover_photo: '/cover.webp',
    start_time: '2026-12-28T10:00:00+00:00',
    end_time: null,
    location: 'IT Park',
    status: 'published',
};
const { cover_photo: _, ...current } = { ...saved, id: 1 };

describe('refreshSaved', () => {
    it('takes the new details and keeps the cover', () => {
        const [event] = refreshSaved([saved], ['1'], [{ ...current, location: 'Ayala', status: 'cancelled' }]);
        expect(event).toEqual({ ...saved, location: 'Ayala', status: 'cancelled' });
    });

    it('returns the same list when nothing changed', () => {
        const list = [saved];
        expect(refreshSaved(list, ['1'], [current])).toBe(list);
    });

    it('keeps an event Cebby no longer lists, marked, and clears the mark if it returns', () => {
        const [gone] = refreshSaved([saved], ['1'], []);
        expect(gone).toEqual({ ...saved, status: UNLISTED });
        expect(refreshSaved([gone!], ['1'], [current])).toEqual([saved]);
    });

    it('leaves alone an event saved after the question was asked', () => {
        const later = { ...saved, id: '2' };
        const list = [saved, later];
        expect(refreshSaved(list, ['1'], [current])).toBe(list);
    });

    it('fills in the end time and status that older saves lack', () => {
        const old = { id: '1', name: 'Cebu JS', start_time: saved.start_time };
        const end_time = '2026-12-28T12:00:00+00:00';
        expect(refreshSaved([old], ['1'], [{ ...current, end_time }])[0]).toMatchObject({ end_time, status: 'published' });
    });
});

describe('idsToCheck', () => {
    it('asks once per event, about the latest saves first, up to the limit', () => {
        const many = Array.from({ length: MAX_IDS + 5 }, (_, i) => ({ id: String(i) }));
        const ids = idsToCheck([...many, { id: '7' }]);
        expect(ids).toHaveLength(MAX_IDS);
        expect(ids.slice(0, 2)).toEqual(['7', String(MAX_IDS + 4)]);
    });

    it('skips anything that is not an id', () => {
        expect(idsToCheck([{ id: null }, { id: 'x,1' }, {}, { id: 3 }])).toEqual(['3']);
    });
});

it('says why an event is off', () => {
    expect([saved, { status: 'cancelled' }, { status: UNLISTED }].map(offLabel)).toEqual([
        null,
        'Cancelled',
        'No longer listed on Cebby',
    ]);
});
