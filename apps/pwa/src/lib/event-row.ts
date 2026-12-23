/**
 * What one event looks like in a list, as plain data. Astro renders it on the
 * server; Saved and Search fill the same markup with it in the browser.
 */
import { resolveVenue } from '../data/venues';
import { timeParts } from './when';

const zone = { timeZone: 'Asia/Manila' } as const;
const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...zone, ...options });
const month = part({ month: 'short' });
const day = part({ day: 'numeric' });
const weekday = part({ weekday: 'short' });
const year = part({ year: 'numeric' });

export interface RowEvent {
    id?: number | string | null;
    slug?: string | null;
    name?: string | null;
    start_time?: string | null;
    end_time?: string | null;
    location?: string | null;
    is_online?: boolean | null;
    status?: string | null;
    cover_photo?: string | null;
}

const CITY =
    /\b(Cebu City|Mandaue(?: City)?|Lapu-?\s?Lapu(?: City)?|Talisay(?: City)?|Danao(?: City)?|Toledo(?: City)?|Consolacion|Liloan|Minglanilla|Cordova)\b/i;

/**
 * A place short enough to read in a list: its name, and its city. Imported
 * addresses also carry postal codes, plus codes, regions and the country. The
 * event's own page has the full text.
 */
export function shortPlace(location: string): string {
    const clean = (s: string) => s.replace(/^\d{4}\s+(?=\D)/, '').trim();
    const [name, ...rest] = location.split(',').map(clean).filter(Boolean);
    if (!name) return location;
    const city = rest.map((s) => CITY.exec(s)?.[1]).find(Boolean);
    return city && !name.toLowerCase().includes(city.toLowerCase()) ? `${name}, ${city}` : name;
}

const APP = /\b(zoom|google meet|ms teams|microsoft teams|webex|discord|webinar|virtual|livestream)\b|https?:/i;

/**
 * An online event is known by its place: "Online (Zoom)". The database's format
 * column, which is where search gets is_online, says "online" for many events
 * held at a real venue, so it only counts when no venue is named.
 */
export function isOnline(event: Pick<RowEvent, 'location' | 'is_online'>) {
    const place = event.location?.trim() ?? '';
    return /^online/i.test(place) || (event.is_online === true && (!place || APP.test(place)));
}

/** Where it is, for a list: "Online", a known venue and its area, or the place and city. */
export function whereLabel(event: Pick<RowEvent, 'location' | 'is_online'>): string {
    if (isOnline(event)) return 'Online';
    const venue = resolveVenue(event.location);
    if (venue) return `${venue.name}, ${venue.neighborhood}`;
    return event.location ? shortPlace(event.location) : '';
}

const FAR = 300 * 86_400_000;

export function rowView(event: RowEvent, now = Date.now()) {
    const start = event.start_time && !Number.isNaN(Date.parse(event.start_time)) ? event.start_time : null;
    const from = start ? Date.parse(start) : NaN;
    return {
        href: `/events/${event.slug || event.id}`,
        name: event.name ?? '',
        cover: event.cover_photo || null,
        date: start
            ? {
                  month: month.format(from),
                  day: day.format(from),
                  // Far from today the year says more than the weekday does.
                  weekday: (Math.abs(from - now) > FAR ? year : weekday).format(from),
              }
            : null,
        // The date is beside it, so this is only the time.
        when: start ? timeParts(start, event.end_time) : '',
        where: whereLabel(event),
        vt: (slot: string) => `event-${slot}-${event.id ?? event.slug ?? ''}`,
    };
}

/** When an event stops being something to go to. Four hours when no end is given. */
export function endsAt(event: Pick<RowEvent, 'start_time' | 'end_time'>): number {
    const from = Date.parse(event.start_time ?? '');
    const to = Date.parse(event.end_time ?? '');
    return to > from ? to : from + 4 * 3_600_000;
}
