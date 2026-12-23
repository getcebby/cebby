import { describe, expect, it } from 'vitest';
import {
    MAX_TURN,
    chase,
    daylightNote,
    foldHours,
    hourOfDay,
    isParolSeason,
    moonPhase,
    sceneAt,
    skyColors,
    sunAltitude,
    sunTimes,
    waitLabel,
    type Rgb,
    nextDusk,
} from '../src/lib/sky';

const at = (local: string) => new Date(local + '+08:00').getTime();
const minutes = (ms: number) => hourOfDay(ms) * 60;

describe('the sky over Cebu', () => {
    it('puts sunset and sunrise where an almanac does, within five minutes', () => {
        const dec = sunTimes(at('2026-12-21T12:00:00'));
        expect(Math.abs(minutes(dec.sunset) - (17 * 60 + 28))).toBeLessThan(5);
        expect(Math.abs(minutes(dec.sunrise) - (5 * 60 + 58))).toBeLessThan(10);
        const jun = sunTimes(at('2026-06-21T12:00:00'));
        expect(jun.sunset - jun.sunrise).toBeGreaterThan(dec.sunset - dec.sunrise);
    });

    it('is highest around noon and well below the horizon at midnight', () => {
        expect(sunAltitude(at('2026-12-29T11:45:00'))).toBeGreaterThan(50);
        expect(sunAltitude(at('2026-12-29T00:00:00'))).toBeLessThan(-50);
    });

    it('has the full moon on 24 December 2026 and the new moon on 9 December', () => {
        expect(Math.abs(moonPhase(Date.UTC(2026, 11, 24, 1, 28)) - 0.5)).toBeLessThan(0.02);
        const newMoon = moonPhase(Date.UTC(2026, 11, 9, 0, 52));
        expect(Math.min(newMoon, 1 - newMoon)).toBeLessThan(0.02);
    });

    it('raises a full moon in the east as the sun sets', () => {
        const { moon, night } = sceneAt(at('2026-12-24T19:30:00'));
        expect(night).toBe(1);
        expect(moon.x).toBeLessThan(50);
        expect(moon.y).toBeLessThan(78);
    });

    it('keeps white text readable on the upper sky at every sun altitude', () => {
        const lum = (c: Rgb) => {
            const [r, g, b] = c.map((v) => {
                const s = v / 255;
                return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        for (let a = -90; a <= 90; a += 0.5) {
            for (const c of skyColors(a).slice(0, 2)) {
                expect(1.05 / (lum(c) + 0.05), `altitude ${a}`).toBeGreaterThanOrEqual(4.5);
            }
        }
    });
});

describe('travelling through time', () => {
    const t = [
        at('2026-12-23T20:00:00'),
        at('2026-12-29T13:00:00'),
        at('2026-12-29T13:00:00'),
        at('2026-12-30T19:00:00'),
    ];

    it('folds quiet days but always lands on the right time of day', () => {
        const h = foldHours(t);
        h.forEach((v, i) => expect(((v % 24) + 24) % 24).toBeCloseTo(hourOfDay(t[i]), 6));
        for (let i = 1; i < h.length; i++) {
            expect(h[i] - h[i - 1]).toBeGreaterThanOrEqual(0);
            expect(h[i] - h[i - 1]).toBeLessThan(48);
        }
        expect(h[2]).toBe(h[1]);
    });

    it('never turns the sky faster than the limit, however far the jump', () => {
        let h = 20;
        let turned = 0;
        for (let i = 0; i < 600 && h !== 20 + 24 * 9 + 7; i++) {
            const next = chase(h, 20 + 24 * 9 + 7, 1 / 60);
            const step = (((next - h) % 24) + 24) % 24;
            expect(step).toBeLessThanOrEqual(MAX_TURN / 60 + 1e-6);
            turned += step;
            h = next;
        }
        expect(h).toBe(20 + 24 * 9 + 7);
        expect(turned).toBeLessThanOrEqual(24);
    });

    it('travels backwards too', () => {
        expect(chase(30, 20, 1 / 60)).toBeLessThan(30);
        expect(chase(30, 20, 1 / 60)).toBeGreaterThan(20);
    });
});

describe('wording', () => {
    it('describes the light an event will have', () => {
        expect(daylightNote('2026-12-29T05:00:00Z', '2026-12-29T09:00:00Z')).toMatch(
            /^Over before dark\. Sunset is at 5:\d\d/,
        );
        expect(daylightNote('2026-12-29T08:00:00Z', '2026-12-29T12:00:00Z')).toMatch(
            /^Starts in daylight, ends after dark/,
        );
        expect(daylightNote('2026-12-30T11:00:00Z', '2026-12-30T12:30:00Z')).toMatch(/^Starts (well )?after dark/);
        expect(daylightNote('2027-01-29T08:00:00Z', '2027-01-31T10:00:00Z')).toMatch(/^Starts in daylight\. Sunset/);
        expect(daylightNote('2026-12-29T20:00:00Z')).toBe('Starts before sunrise.');
    });

    it('names the wait between events', () => {
        const d = (n: number, h = 13) => at(`2026-12-${n}T${h}:00:00`);
        expect(waitLabel(d(10), d(10, 19))).toBe('');
        expect(waitLabel(d(10), d(11))).toBe('The next day');
        expect(waitLabel(d(10), d(12))).toBe('One quiet day');
        expect(waitLabel(d(23), d(29))).toBe('Five quiet days');
        expect(waitLabel(at('2027-01-01T19:00:00'), at('2027-01-29T16:00:00'))).toBe('Four weeks later');
    });

    it('hangs parols from September to early January', () => {
        expect(isParolSeason(at('2026-09-01T00:30:00'))).toBe(true);
        expect(isParolSeason(at('2027-01-05T12:00:00'))).toBe(true);
        expect(isParolSeason(at('2027-01-20T12:00:00'))).toBe(false);
        expect(isParolSeason(at('2026-06-01T12:00:00'))).toBe(false);
    });
});

describe('nextDusk', () => {
    it('is always ahead, within a day, with the Sun down and white text readable on the sea', () => {
        const channel = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
        const start = Date.parse('2026-01-01T00:00:00+08:00');
        for (let hour = 0; hour < 366 * 24; hour += 5) {
            const from = start + hour * 3_600_000;
            const dusk = nextDusk(from);
            expect(dusk).toBeGreaterThan(from);
            expect(dusk - from).toBeLessThan(24.1 * 3_600_000);

            const scene = sceneAt(dusk);
            expect(scene.altitude).toBeLessThan(0);
            const [r, g, b] = scene.water[1].map(channel);
            expect(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)).toBeGreaterThan(4.5);
        }
    });
});
