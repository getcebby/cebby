/** When an event runs, in words, always in Manila time. */
import { endsAt } from './event-row';
import { dayNumber } from './sky';

const zone = { timeZone: 'Asia/Manila' } as const;
const day = new Intl.DateTimeFormat('en-US', { ...zone, weekday: 'long', month: 'long', day: 'numeric' });
const time = new Intl.DateTimeFormat('en-US', { ...zone, hour: 'numeric', minute: '2-digit' });
/** ICU puts a narrow no-break space before AM and PM; a plain one is easier to match and copy. */
const at = (ms: number) => time.format(ms).replace(/\s/g, ' ');

/** The end, when it is usable: after the start, and by when the night is over if it ran past midnight. */
function ending(start: string, end?: string | null) {
    const from = Date.parse(start);
    const to = end ? Date.parse(end) : NaN;
    if (!(to > from)) return null;
    // A party that ends at 2 AM belongs to the evening it began.
    const oneSitting = day.format(from) === day.format(to) || to - from < 12 * 3_600_000;
    return { to, oneSitting };
}

/**
 * "Tuesday, December 29," then "1:00 to 5:00 PM". Two pieces, so a narrow screen
 * can break between the date and the time and nowhere else.
 */
export function whenParts(start: string, end?: string | null): [string, string] {
    const from = Date.parse(start);
    const date = day.format(from);
    const last = ending(start, end);
    if (!last) return [`${date},`, at(from)];
    if (!last.oneSitting) return [`${date}, ${at(from)}`, `to ${day.format(last.to)}, ${at(last.to)}`];
    const half = (ms: number) => at(ms).slice(-2);
    const opens = half(from) === half(last.to) ? at(from).slice(0, -3) : at(from);
    return [`${date},`, `${opens} to ${at(last.to)}`];
}

/** "1:00 to 5:00 PM", for a list that already shows the date. */
export function timeParts(start: string, end?: string | null): string {
    const last = ending(start, end);
    if (last && !last.oneSitting) return `${at(Date.parse(start))} to ${day.format(last.to)}, ${at(last.to)}`;
    return whenParts(start, end)[1];
}

/** "Happening now," then "until 5:00 PM" */
export function liveParts(start: string, end?: string | null): [string, string?] {
    const last = ending(start, end);
    if (!last) return ['Happening now'];
    return ['Happening now,', `until ${last.oneSitting ? at(last.to) : `${day.format(last.to)}, ${at(last.to)}`}`];
}

export type EventState = 'live' | 'today' | 'later' | 'over';

/** Whether an event is on, still to come today in Cebu, on another day, or over. */
export function eventState(start: string, end: string | null | undefined, now: number): EventState {
    const from = Date.parse(start);
    if (now > endsAt({ start_time: start, end_time: end })) return 'over';
    if (now >= from) return 'live';
    return dayNumber(from) === dayNumber(now) ? 'today' : 'later';
}

export interface WhenNow {
    state: EventState;
    tag: string | null;
    words: string[];
}

/** The homepage's line for when an event is: a tag if it is today, and the rest in pieces that don't break. */
export function whenNow(start: string, end: string | null | undefined, now: number): WhenNow {
    const state = eventState(start, end, now);
    if (state === 'over') return { state, tag: null, words: ['This event is over.'] };
    if (state === 'later') return { state, tag: null, words: [...whenParts(start, end)] };
    if (state === 'today') return { state, tag: 'Today', words: [timeParts(start, end)] };
    const until = liveParts(start, end)[1];
    return { state, tag: 'Happening now', words: until ? [until] : [] };
}
