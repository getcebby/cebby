// Which of a Luma account's events the scheduled import leaves out because of
// where they happen. Pure, so it can be tested without the database.
import { isInCebu } from '@service/core/supabase/shared/cebu-rule.ts';
import type { LumaAccountDetails, LumaEvent } from './types.ts';

// Philippine places outside Cebu that Luma events name. Only used for an address
// typed by hand, which has no city or region of its own to judge by.
const ELSEWHERE =
    /\b(metro manila|manila|taguig|bgc|bonifacio global city|makati|pasig|pasay|mandaluyong|quezon city|parañaque|paranaque|muntinlupa|alabang|marikina|davao|iloilo|bacolod|dumaguete|tagbilaran|bohol|baguio|cagayan de oro|tacloban|pampanga|cavite)\b/i;

/**
 * Why an event is left out, or null when it can be imported.
 * - In person outside Cebu: left out for every account.
 * - Online, or in person with no place given (or a typed address that names no
 *   place we know, like "Venue to be announced"): left out only for an account set
 *   to `cebu_in_person_only`. Other accounts keep them, as before: the import
 *   can't tell where they belong, and a Cebu host may show the venue only to guests.
 */
export function skipReason(event: LumaEvent, details: LumaAccountDetails | null): string | null {
    const cebuInPersonOnly = details?.cebu_in_person_only === true;

    if (event.location_type && event.location_type !== 'offline') {
        return cebuInPersonOnly ? 'online' : null;
    }

    // Not event.city: that can be the calendar's, which says where the community is, not this event.
    const place = { ...event.own_place, address: event.location };
    if (!place.city && !place.region && !place.address) return cebuInPersonOnly ? 'no place given' : null;
    if (isInCebu(place)) return null;
    const onlyText = !place.city && !place.region && !place.country;
    if (onlyText && !ELSEWHERE.test(place.address ?? '')) return cebuInPersonOnly ? 'no known place given' : null;
    return `outside Cebu (${place.city ?? place.address ?? place.region})`;
}
