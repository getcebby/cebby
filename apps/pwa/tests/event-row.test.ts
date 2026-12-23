import { describe, expect, it } from 'vitest';
import { endsAt, rowView, shortPlace, whereLabel } from '../src/lib/event-row';

const NOW = Date.parse('2026-12-23T12:00:00Z');

describe('rowView', () => {
    it('writes the date in Manila time, not the server or browser time', () => {
        // 11 PM UTC on the 28th is 7 AM on Tuesday the 29th in Cebu.
        const view = rowView({ id: 7, start_time: '2026-12-28T23:00:00Z', end_time: '2026-12-29T02:00:00Z' }, NOW);
        expect(view.date).toMatchObject({ month: 'Dec', day: '29', weekday: 'Tue' });
        expect(view.when).toBe('7:00 to 10:00 AM');
    });

    it('says which day a long event ends', () => {
        const view = rowView({ start_time: '2027-01-29T08:00:00Z', end_time: '2027-01-31T10:00:00Z' }, NOW);
        expect(view.when).toBe('4:00 PM to Sunday, January 31, 6:00 PM');
    });

    it('shows the year instead of the weekday when the date is far off', () => {
        expect(rowView({ start_time: '2025-03-04T02:00:00Z' }, NOW).date).toMatchObject({ day: '4', weekday: '2025' });
        expect(rowView({ start_time: '2027-01-01T11:00:00Z' }, NOW).date).toMatchObject({ day: '1', weekday: 'Fri' });
    });

    it('links by slug, then by id', () => {
        expect(rowView({ id: 7, slug: 'demo-day' }, NOW).href).toBe('/events/demo-day');
        expect(rowView({ id: 7 }, NOW).href).toBe('/events/7');
    });

    it('survives an event saved without a usable date', () => {
        expect(rowView({ id: 7, name: 'Demo', start_time: 'soon' }, NOW)).toMatchObject({ date: null, when: '' });
    });
});

describe('whereLabel', () => {
    it('says online, or the place and its city without the rest of the address', () => {
        expect(whereLabel({ location: 'Zoom', is_online: true })).toBe('Online');
        expect(whereLabel({ location: 'Online (Zoom)' })).toBe('Online');
        expect(whereLabel({ location: null })).toBe('');
        expect(shortPlace('CoffeeBay, Abad Street, Cebu City, Central Visayas 6000')).toBe('CoffeeBay, Cebu City');
        expect(shortPlace('Hall 2, 8VGW+8H2, Cebu City, 6000 Cebu, Philippines')).toBe('Hall 2, Cebu City');
        expect(shortPlace('6000 Cebu City, Philippines')).toBe('Cebu City');
        expect(shortPlace('A house in Talamban')).toBe('A house in Talamban');
    });
});

describe('endsAt', () => {
    it('uses the end when it is after the start, else four hours', () => {
        const start_time = '2026-12-29T05:00:00Z';
        expect(endsAt({ start_time, end_time: '2026-12-29T09:30:00Z' })).toBe(Date.parse('2026-12-29T09:30:00Z'));
        expect(endsAt({ start_time, end_time: '2026-12-29T04:00:00Z' })).toBe(Date.parse('2026-12-29T09:00:00Z'));
        expect(endsAt({ start_time })).toBe(Date.parse('2026-12-29T09:00:00Z'));
    });
});
