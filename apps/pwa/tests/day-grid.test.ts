import { describe, expect, it } from 'vitest';
import { dateKey, dayStart, monthDays, monthFrom, monthKey, weekdayOf, weeksAhead } from '../src/lib/day-grid';
import { dayNumber } from '../src/lib/sky';

const NOW = Date.parse('2026-12-23T12:00:00Z'); // Wednesday evening in Cebu

describe('weeksAhead', () => {
    it('starts on this Sunday and shows four weeks', () => {
        const days = weeksAhead(NOW, []);
        expect(days).toHaveLength(28);
        expect(dateKey(days[0])).toBe('2026-12-20');
        expect(weekdayOf(days[0])).toBe(0);
    });

    it('grows to the last event, but not past six weeks', () => {
        expect(weeksAhead(NOW, [Date.parse('2027-01-19T01:00:00Z')])).toHaveLength(35);
        expect(weeksAhead(NOW, [Date.parse('2027-06-01T01:00:00Z')])).toHaveLength(42);
    });
});

describe('monthDays', () => {
    it('puts the 1st under its weekday', () => {
        const days = monthDays(2026, 12); // December 1, 2026 is a Tuesday
        expect(days.slice(0, 2)).toEqual([null, null]);
        expect(dateKey(days[2]!)).toBe('2026-12-01');
        expect(dateKey(days.at(-1)!)).toBe('2026-12-31');
    });
});

describe('monthFrom', () => {
    it('uses the month in Cebu, where the 1st comes before it does on the server', () => {
        const newYearInCebu = Date.parse('2026-12-31T16:30:00Z');
        expect(monthFrom(null, newYearInCebu)).toEqual({ year: 2027, month: 1 });
    });

    it('reads ?date= and ignores what is not a date', () => {
        expect(monthFrom('2026-11-01', NOW)).toEqual({ year: 2026, month: 11 });
        expect(monthFrom('2026-99-01', NOW)).toEqual({ year: 2026, month: 12 });
        expect(monthFrom('soon', NOW)).toEqual({ year: 2026, month: 12 });
    });
});

it('counts months across years', () => {
    expect(monthKey(2026, 12, 1)).toBe('2027-01-01');
    expect(monthKey(2026, 1, -1)).toBe('2025-12-01');
});

it('starts a day at midnight in Cebu', () => {
    expect(new Date(dayStart(dayNumber(NOW))).toISOString()).toBe('2026-12-22T16:00:00.000Z');
});
