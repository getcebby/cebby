import { describe, expect, it } from 'vitest';
import { whereLabel } from '../src/lib/event-row';
import { splitRows, toRow } from '../src/lib/search-rows';

const NOW = Date.parse('2026-12-23T12:00:00Z');

describe('splitRows', () => {
    it('separates what is over, in the order the search gave', () => {
        const rows = [
            { id: 1, start_time: '2026-11-01T05:00:00Z' },
            { id: 2, start_time: '2026-12-29T05:00:00Z' },
            { id: 3, start_time: '2026-12-23T11:00:00Z' }, // on now
            { id: 4, start_time: '2025-11-01T05:00:00Z' },
            { id: 5, start_time: null },
        ];
        const { ahead, over } = splitRows(rows, NOW);
        expect(ahead.map((r) => r.id)).toEqual([2, 3, 5]);
        expect(over.map((r) => r.id)).toEqual([1, 4]);
    });
});

it('turns a search document into a row', () => {
    const doc = { id: '9', slug: 'demo', name: 'Demo', start_time: Date.parse('2026-12-29T05:00:00Z') / 1000 };
    expect(toRow(doc as never)).toMatchObject({
        id: '9',
        slug: 'demo',
        start_time: '2026-12-29T05:00:00.000Z',
        end_time: null,
    });
});

describe('where a search result is', () => {
    const doc = (fields: object) => ({ id: '9', name: 'Demo', start_time: 1798520400, ...fields }) as never;

    // Prod, 2026-12-23: 154 events held at enspace, lyf and the like carry format "online".
    it('names the venue even when the index says online', () => {
        expect(whereLabel(toRow(doc({ location: 'lyf Cebu City', is_online: true })))).toBe('lyf Cebu City, IT Park');
    });

    it('says online when there is no venue, or the place is an app', () => {
        expect(whereLabel(toRow(doc({ location: '', is_online: true })))).toBe('Online');
        expect(whereLabel(toRow(doc({ location: 'Zoom', is_online: true })))).toBe('Online');
        expect(whereLabel(toRow(doc({ location: 'Google Meet', is_online: true })))).toBe('Online');
    });
});

it('keeps an old save, which has no end time, ahead until its day is over', () => {
    // Saves made before the redesign never stored when the event ends.
    const saved = { id: 1, name: 'Conference', start_time: '2026-12-23T01:00:00Z' };
    expect(splitRows([saved], Date.parse('2026-12-23T08:00:00Z')).ahead).toHaveLength(1);
    expect(splitRows([saved], Date.parse('2026-12-23T16:01:00Z')).over).toHaveLength(1);
});
