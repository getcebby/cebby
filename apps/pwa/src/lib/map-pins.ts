/** Which events go on a map, and where. Server and browser share it. */
import { resolveVenue } from '../data/venues';
import type { EventFromDB } from '../types/database';
import { isOnline } from './event-row';

export type Point = { lat: number; lng: number };

export interface MapPin extends Point {
    /** The registry's id for a known venue, or one made from the place itself. */
    slug: string;
    name: string;
    neighborhood: string | null;
    /** True for a known venue, which has its own page at /venues/[slug]. */
    hasVenuePage: boolean;
    events: { id: string | number; name: string; slug: string | null; start_time: string }[];
}

// Geocoders sometimes answer with Tuvalu for text like "Onlineevent, Cebu".
const CEBU = { minLat: 9, maxLat: 11.5, minLng: 123, maxLng: 124.5 };
export const inCebu = (lat: number, lng: number) =>
    lat >= CEBU.minLat && lat <= CEBU.maxLat && lng >= CEBU.minLng && lng <= CEBU.maxLng;

/** Where the event is: its own coordinates when they are in Cebu, else its known venue's. */
export function cebuPoint(event: Pick<EventFromDB, 'location' | 'location_details'>): Point | null {
    const { latitude: lat, longitude: lng } = event.location_details ?? {};
    if (lat != null && lng != null && inCebu(lat, lng)) return { lat, lng };
    const venue = resolveVenue(event.location);
    return venue?.lat != null && venue?.lng != null ? { lat: venue.lat, lng: venue.lng } : null;
}

/** One pin per place, and how many events have none. */
export function mapPins(events: EventFromDB[]): { pins: MapPin[]; online: number; unknown: number } {
    const pins = new Map<string, MapPin>();
    let online = 0;
    let unknown = 0;
    for (const event of events) {
        if (isOnline(event)) {
            online++;
            continue;
        }
        const point = cebuPoint(event);
        if (!point) {
            unknown++;
            continue;
        }
        const venue = resolveVenue(event.location);
        const place = event.location?.replace(/\s+/g, ' ').trim();
        const slug = venue?.slug ?? `loc:${place?.toLowerCase() || `${point.lat},${point.lng}`}`;
        const pin = pins.get(slug) ?? {
            slug,
            name: venue?.name ?? (place || 'Place not named'),
            neighborhood: venue?.neighborhood ?? null,
            ...point,
            hasVenuePage: !!venue,
            events: [],
        };
        pins.set(slug, pin);
        pin.events.push({ id: event.id, name: event.name, slug: event.slug ?? null, start_time: event.start_time });
    }
    return { pins: [...pins.values()], online, unknown };
}

const date = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
export const pinDate = (start: string) => date.format(Date.parse(start));
