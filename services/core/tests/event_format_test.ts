import { describe, it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import { eventFormat } from '../supabase/shared/event-format.ts';

describe('eventFormat', () => {
    it('is in person when a venue is named, even without coordinates', () => {
        expect(eventFormat({ place: 'enspace Cebu (Business Park)' })).toBe('in_person');
        expect(eventFormat({ saysOnline: false, place: 'Handuraw Pizza' })).toBe('in_person');
    });

    it('is online when the source says so', () => {
        expect(eventFormat({ saysOnline: true, place: null })).toBe('online');
    });

    it('is in person when the source says it is not online, before it has a place', () => {
        expect(eventFormat({ saysOnline: false, place: null })).toBe('in_person');
    });

    it("is online at Meetup's placeholder venue, which has coordinates in Tuvalu", () => {
        expect(eventFormat({ place: 'Online event' })).toBe('online');
    });

    it('is online when the place is an app or a link, whatever the source says', () => {
        for (const place of ['Online', 'Online (Zoom)', 'Google Meet', 'http://bit.ly/ReactCebuFPES6']) {
            expect(eventFormat({ saysOnline: false, place })).toBe('online');
        }
    });

    it('is online when nothing names a place', () => {
        expect(eventFormat({ place: null })).toBe('online');
        expect(eventFormat({ place: '  ' })).toBe('online');
    });
});
