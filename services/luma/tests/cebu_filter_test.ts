import { describe, it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import { skipReason } from '../supabase/functions/_shared/cebu-filter.ts';
import { parseLumaEventHtml } from '../supabase/functions/_shared/lumautils.ts';
import { nextDataPage } from './helpers.ts';

const ONLY_CEBU = { cebu_in_person_only: true };

/** An event as the import reads it from a Luma page. */
function lumaEvent(event: Record<string, unknown>, calendar?: Record<string, unknown>) {
    const data = {
        event: {
            api_id: 'evt-1',
            name: 'Code Meets Animation',
            url: 'hl4x5b0x',
            start_at: '2026-10-24T05:00:00.000Z',
            location_type: 'offline',
            ...event,
        },
        calendar,
    };
    return parseLumaEventHtml(nextDataPage({ pageProps: { initialData: { data } } }))!;
}

const geo = (city: string | null, region: string, full_address?: string, country = 'Philippines') => ({
    geo_address_info: { city, region, country, full_address },
});
const CEBU_CALENDAR = { api_id: 'cal-1', name: 'AWS UG Cebu', geo_city: 'Cebu City', geo_region: 'Central Visayas' };

describe('skipReason', () => {
    it('keeps in-person events in Cebu, for any account', () => {
        for (
            const place of [
                geo('Cebu City', 'Central Visayas'),
                geo('Mandaue', 'Central Visayas', 'JDN Square, Mandaue, 6014 Cebu, Philippines'),
                geo('Lapu-Lapu City', 'Central Visayas'),
            ]
        ) {
            expect(skipReason(lumaEvent(place), null)).toBeNull();
            expect(skipReason(lumaEvent(place), ONLY_CEBU)).toBeNull();
        }
    });

    it('leaves out in-person events elsewhere, for any account', () => {
        for (
            const place of [
                geo('Pasig', 'Kalakhang Maynila'),
                geo('Makati City', 'Metro Manila'),
                geo('Tagbilaran City', 'Central Visayas', 'Capitol, Tagbilaran City, Bohol, Philippines'),
                geo('Davao City', 'Davao Region'),
                geo('Tambon Mae Hia', 'Chang Wat Chiang Mai', undefined, 'Thailand'),
            ]
        ) {
            expect(skipReason(lumaEvent(place), null)).toContain('outside Cebu');
            expect(skipReason(lumaEvent(place), ONLY_CEBU)).toContain('outside Cebu');
        }
    });

    it("doesn't take the calendar's city for the event's", () => {
        const event = lumaEvent(geo(null, 'Metro Manila', 'Ayala Avenue, Makati, Metro Manila'), CEBU_CALENDAR);
        expect(event.city).toBe('Cebu City');
        expect(skipReason(event, null)).toContain('outside Cebu');
    });

    it("uses the event's own region when it names no city", () => {
        const place = {
            geo_address_info: { name: 'Private venue', city: null, region: 'Cebu', country: 'Philippines' },
        };
        const event = lumaEvent(place, CEBU_CALENDAR);
        expect(skipReason(event, null)).toBeNull();
        expect(skipReason(event, ONLY_CEBU)).toBeNull();
    });

    it('leaves out online events only when the account is set to Cebu in person', () => {
        const event = lumaEvent({ location_type: 'zoom' }, CEBU_CALENDAR);
        expect(skipReason(event, null)).toBeNull();
        expect(skipReason(event, ONLY_CEBU)).toBe('online');
    });

    it('leaves out events with no place only when the account is set to Cebu in person', () => {
        const event = lumaEvent({}, CEBU_CALENDAR);
        expect(skipReason(event, null)).toBeNull();
        expect(skipReason(event, ONLY_CEBU)).toBe('no place given');
    });

    describe('with an address the host typed by hand', () => {
        const typed = (address: string, mode = 'shown') => ({ geo_address_info: { type: 'manual', address, mode } });
        const TAGUIG =
            'Unit 3308, High Street South Corporate Plaza Tower 2, 26th St and 11th Ave, Bonifacio Global City, Taguig 1634, Metro Manila, Philippines';

        it('leaves out one outside Cebu, for any account', () => {
            const event = lumaEvent(typed(TAGUIG), CEBU_CALENDAR);
            expect(event.location).toBe(TAGUIG);
            expect(skipReason(event, null)).toContain('outside Cebu');
            expect(skipReason(event, ONLY_CEBU)).toContain('outside Cebu');
        });

        it('keeps one in Cebu, for any account', () => {
            const event = lumaEvent(typed('5F Skyrise 4, IT Park, Cebu City'));
            expect(event.location).toBe('5F Skyrise 4, IT Park, Cebu City');
            expect(skipReason(event, null)).toBeNull();
            expect(skipReason(event, ONLY_CEBU)).toBeNull();
        });

        it('treats one that names no place we know like an event with no place', () => {
            const event = lumaEvent(typed('Venue to be announced'));
            expect(skipReason(event, null)).toBeNull();
            expect(skipReason(event, ONLY_CEBU)).toBe('no known place given');
        });

        it('still leaves out a picked place outside Cebu that has only a name', () => {
            const event = lumaEvent({ geo_address_info: { name: 'Singapore Expo, Singapore' } });
            expect(skipReason(event, null)).toContain('outside Cebu');
        });

        it("doesn't publish one that isn't shown to everyone", () => {
            expect(lumaEvent(typed(TAGUIG, 'hidden')).location).toBeNull();
        });
    });
});
