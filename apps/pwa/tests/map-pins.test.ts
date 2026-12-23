import { describe, expect, it } from 'vitest';
import { cebuPoint, mapPins, pinDate } from '../src/lib/map-pins';
import type { EventFromDB } from '../src/types/database';

const event = (fields: object) =>
    ({
        id: 1,
        name: 'Demo',
        start_time: '2026-12-29T05:00:00Z',
        location: 'Somewhere, Cebu City',
        ...fields,
    }) as unknown as EventFromDB;
const at = (latitude: number, longitude: number) => ({ location_details: { latitude, longitude } });

describe('mapPins', () => {
    it('survives an event with a point but no written place', () => {
        const { pins } = mapPins([event({ location: null, ...at(10.33, 123.9) })]);
        expect(pins).toHaveLength(1);
        expect(pins[0].name).toBe('Place not named');
    });

    it('keeps two unnamed places apart', () => {
        const { pins } = mapPins([
            event({ id: 1, location: null, ...at(10.33, 123.9) }),
            event({ id: 2, location: '', ...at(10.28, 123.88) }),
        ]);
        expect(pins).toHaveLength(2);
    });

    it('counts online events apart from places it could not find', () => {
        const { pins, online, unknown } = mapPins([
            event({ id: 1, location: 'Online (Zoom)' }),
            event({ id: 2, location: 'A hall nobody knows' }),
            event({ id: 3, ...at(10.33, 123.9) }),
        ]);
        expect({ pins: pins.length, online, unknown }).toEqual({ pins: 1, online: 1, unknown: 1 });
    });
});

describe('cebuPoint', () => {
    it('refuses a point outside Cebu', () => {
        expect(cebuPoint(event({ ...at(-8.5, 179.2) }))).toBeNull();
        expect(cebuPoint(event({ ...at(10.33, 123.9) }))).toEqual({ lat: 10.33, lng: 123.9 });
    });
});

it('dates a pin in Cebu time, wherever the visitor is', () => {
    // 7 AM on the 24th in Cebu is still the 23rd in New York.
    expect(pinDate('2026-12-24T07:00:00+08:00')).toBe('Dec 24');
});
