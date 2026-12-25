// Which of a Luma account's events the scheduled import leaves out because of
// where they happen. Pure, so it can be tested without the database.
import { isInCebu } from '@service/core/supabase/shared/cebu-rule.ts';
import type { LumaAccountDetails, LumaEvent } from './types.ts';

/**
 * Why an event is left out, or null when it can be imported.
 * - In person outside Cebu: left out for every account.
 * - Online, or in person with no place given: left out only for an account set
 *   to `cebu_in_person_only`. Other accounts keep them, as before: the import
 *   can't tell where they belong, and a Cebu host may show the venue only to guests.
 */
export function skipReason(event: LumaEvent, details: LumaAccountDetails | null): string | null {
    const cebuInPersonOnly = details?.cebu_in_person_only === true;

    if (event.location_type && event.location_type !== 'offline') {
        return cebuInPersonOnly ? 'online' : null;
    }

    // A city borrowed from the calendar says where the community is, not where this event is.
    const own = event.city_from_calendar ? null : event;
    const place = {
        city: own?.city ?? null,
        region: own?.region ?? null,
        country: own?.country ?? null,
        address: event.location,
    };
    if (!place.city && !place.region && !place.address) return cebuInPersonOnly ? 'no place given' : null;
    return isInCebu(place) ? null : `outside Cebu (${place.city ?? place.address ?? place.region})`;
}
