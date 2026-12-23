/** Days as numbers (see dayNumber in sky.ts), laid out in weeks that start on Sunday. */
import { dayNumber } from './sky';

const DAY = 86_400_000;
const MANILA_OFFSET = 8 * 3_600_000;

/** Midnight in Cebu at the start of a day. */
export const dayStart = (day: number) => day * DAY - MANILA_OFFSET;
/** 0 for Sunday. Day 0 is Thursday, January 1, 1970. */
export const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;
/** "2026-12-29" */
export const dateKey = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

/**
 * Whole weeks from this one: at least four, and up to six when that is what it
 * takes to show the last event.
 */
export function weeksAhead(now: number, starts: number[]): number[] {
    const today = dayNumber(now);
    const first = today - weekdayOf(today);
    const last = Math.max(today, ...starts.map(dayNumber));
    const weeks = Math.min(6, Math.max(4, Math.ceil((last - first + 1) / 7)));
    return Array.from({ length: weeks * 7 }, (_, i) => first + i);
}

/** The days of the month that contains `date` ("2026-12-01"), with blanks before the 1st. */
export function monthDays(year: number, month: number): (number | null)[] {
    const first = Date.UTC(year, month - 1, 1) / DAY;
    const count = Date.UTC(year, month, 1) / DAY - first;
    return [...Array<null>(weekdayOf(first)).fill(null), ...Array.from({ length: count }, (_, i) => first + i)];
}

/** Year and month (1 to 12) from ?date=, or this month in Cebu when it is missing or not a date. */
export function monthFrom(param: string | null, now: number): { year: number; month: number } {
    const match = /^(\d{4})-(\d{2})(?:-\d{2})?/.exec(param ?? '');
    const [year, month] = match ? [Number(match[1]), Number(match[2])] : dateKey(dayNumber(now)).split('-').map(Number);
    if (month < 1 || month > 12) return monthFrom(null, now);
    return { year, month };
}

/** "2026-12-01", counting months across years. */
export function monthKey(year: number, month: number, add = 0): string {
    return new Date(Date.UTC(year, month - 1 + add, 1)).toISOString().slice(0, 10);
}
