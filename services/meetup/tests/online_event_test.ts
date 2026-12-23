import { it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import { stub } from 'jsr:@std/testing/mock';
import { fetchMeetupEvent } from '../supabase/functions/_shared/meetuputils.ts';
import { EVENT_URL, eventPage } from './helpers.ts';

it('drops the coordinates Meetup gives an online event, which point at Tuvalu', async () => {
    const venue = { name: 'Online event', address: '', city: '', lat: -8.521147, lng: 179.1962 };
    const page = eventPage('2099-01-15T18:00:00+08:00').replace(
        /"Venue:27001":\{[^}]*\}/,
        () => `"Venue:27001":${JSON.stringify(venue)}`,
    );
    const fetchStub = stub(globalThis, 'fetch', () => Promise.resolve(new Response(page)));
    try {
        const event = await fetchMeetupEvent(EVENT_URL);
        expect(event?.location).toBe('Online event');
        expect(event?.location_details).toBe(null);
    } finally {
        fetchStub.restore();
    }
});
