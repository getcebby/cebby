/**
 * The sky over Cebu, as plain math.
 *
 * Used on the server (to paint the right sky into the first HTML) and in the
 * browser (to move it as the visitor scrolls through time). No DOM in here.
 *
 * Positions use the standard low-precision formulas for the Sun and Moon.
 * They are good to about a degree, which is a few minutes of sunset time and
 * far below what the drawing can show.
 */

export const CEBU = { lat: 10.3157, lng: 123.8854 };

const RAD = Math.PI / 180;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Asia/Manila has no daylight saving time, so a fixed offset is exact. */
const MANILA_OFFSET = 8 * HOUR;

const wrap360 = (d: number) => ((d % 360) + 360) % 360;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Days since the J2000 epoch. */
const j2000 = (ms: number) => ms / DAY - 10957.5;

/** Hours since midnight in Cebu, 0 up to 24. */
export function hourOfDay(ms: number): number {
    return ((((ms + MANILA_OFFSET) % DAY) + DAY) % DAY) / HOUR;
}

/** A number that changes at midnight in Cebu. */
export function dayNumber(ms: number): number {
    return Math.floor((ms + MANILA_OFFSET) / DAY);
}

/** Local sidereal time in degrees: which part of the star field is overhead. */
export function siderealDegrees(ms: number): number {
    return wrap360(280.46062 + 360.98564737 * j2000(ms) + CEBU.lng);
}

function eclipticToEquatorial(lon: number, lat: number) {
    const e = 23.439 * RAD;
    const l = lon * RAD;
    const b = lat * RAD;
    return {
        ra: wrap360(Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l)) / RAD),
        dec: Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l)) / RAD,
    };
}

export function sunPosition(ms: number) {
    const d = j2000(ms);
    const g = (357.529 + 0.98560028 * d) * RAD;
    const lon = wrap360(280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
    return { lon, ...eclipticToEquatorial(lon, 0) };
}

export function moonPosition(ms: number) {
    const d = j2000(ms);
    const anomaly = (134.963 + 13.064993 * d) * RAD;
    const lon = wrap360(218.316 + 13.176396 * d + 6.289 * Math.sin(anomaly));
    const lat = 5.128 * Math.sin((93.272 + 13.22935 * d) * RAD);
    return { lon, ...eclipticToEquatorial(lon, lat) };
}

/** Position in the lunar cycle: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export function moonPhase(ms: number): number {
    return wrap360(moonPosition(ms).lon - sunPosition(ms).lon) / 360;
}

/**
 * Where something in the sky lands on a drawing that looks south, with east
 * on the left. x and y are -1 to 1; y is the sine of the altitude, so 0 is the
 * horizon. north > 0 means it is behind the viewer.
 */
export function project(hourAngle: number, dec: number) {
    const h = hourAngle * RAD;
    const d = dec * RAD;
    const p = CEBU.lat * RAD;
    return {
        x: Math.cos(d) * Math.sin(h),
        y: Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h),
        north: Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(h),
    };
}

/** Degrees above the horizon. Negative after sunset. */
export function sunAltitude(ms: number): number {
    return Math.asin(project(siderealDegrees(ms) - sunPosition(ms).ra, sunPosition(ms).dec).y) / RAD;
}

/** Sunrise and sunset (ms) on the Cebu calendar day that contains `ms`. */
export function sunTimes(ms: number) {
    const midnight = dayNumber(ms) * DAY - MANILA_OFFSET;
    // -0.833 is the usual allowance for refraction and the Sun's radius.
    const cross = (from: number, to: number) => {
        let lo = from;
        let hi = to;
        const rising = sunAltitude(hi) > sunAltitude(lo);
        for (let i = 0; i < 20; i++) {
            const mid = (lo + hi) / 2;
            if (sunAltitude(mid) > -0.833 === rising) hi = mid;
            else lo = mid;
        }
        return (lo + hi) / 2;
    };
    return {
        sunrise: cross(midnight + 3 * HOUR, midnight + 10 * HOUR),
        sunset: cross(midnight + 14 * HOUR, midnight + 21 * HOUR),
    };
}

/* ---------------------------------------------------------------- colour -- */

export type Rgb = [number, number, number];

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => lerp(a[i], b[i], t)) as Rgb;
export const css = (c: Rgb) => `rgb(${c.map(Math.round).join(' ')})`;

/**
 * Sky colour by Sun altitude, from the top of the sky down to the horizon.
 * The first two stops carry white text, so they stay dark enough for it at
 * every hour (tests/sky.test.ts holds them to 4.5:1). Cebby's purple is the
 * colour of dusk.
 */
const SKY: [altitude: number, ...stops: Rgb[]][] = (
    [
        [-18, '#070b1f', '#0e1638', '#1c2756', '#2f3d73'],
        [-9, '#0d1140', '#231d61', '#4b2f8a', '#7f4fa6'],
        [-4, '#1a1752', '#4a2794', '#9b41ab', '#ef7d9d'],
        [0, '#23286f', '#653397', '#cf5c88', '#ffab6b'],
        [7, '#1d4a92', '#41599f', '#c48d86', '#ffcf94'],
        [20, '#1157a6', '#226cb8', '#62a8da', '#c3e1ec'],
        [60, '#0b53a8', '#1b6bbd', '#5cacE4', '#b7e0f3'],
    ] as [number, string, string, string, string][]
).map(([a, ...s]) => [a, ...s.map(hex)] as [number, ...Rgb[]]);

export function skyColors(altitude: number): Rgb[] {
    const a = clamp(altitude, SKY[0][0], SKY[SKY.length - 1][0]);
    const i = Math.max(
        1,
        SKY.findIndex(([key]) => key >= a),
    );
    const [a0, ...from] = SKY[i - 1];
    const [a1, ...to] = SKY[i];
    const t = (a - a0) / (a1 - a0);
    return from.map((c, k) => mix(c, to[k], t));
}

/** 0 in daylight, 1 once the city lights are fully on. */
export function nightness(altitude: number): number {
    return clamp((3 - altitude) / 11, 0, 1);
}

/** Everything the scene needs to draw one moment. x and y are percentages. */
export function sceneAt(moment: number, hours = hourOfDay(moment)) {
    // `hours` drives the Sun, `moment` the date. They differ only while the
    // page travels between events, when several days pass in one turn of the sky.
    const sun = sunPosition(moment);
    const moon = moonPosition(moment);
    const drift = ((hours - hourOfDay(moment)) * 360) / 24;
    const sidereal = siderealDegrees(moment) + drift;
    const place = ({ x, y }: { x: number; y: number }) => ({
        x: 50 + x * 42,
        // The horizon is at 78% of the scene and overhead is near its top.
        y: Math.max(8, 78 - y * 82),
    });
    const sunAt = project(sidereal - sun.ra, sun.dec);
    const altitude = Math.asin(sunAt.y) / RAD;
    const [top, upper, lower, horizon] = skyColors(altitude);
    const night = nightness(altitude);
    // Green hills, blue-grey city, navy bridge, turquoise channel. All go to
    // the same dark blue at night, when only the lights tell them apart.
    // As the Sun gets low their own colours give way to the sky's, or the
    // sunset would turn the hills brown and the sea olive.
    const lit = clamp(altitude / 14, 0, 1);
    const toNight = (day: Rgb) => mix(mix(upper, day, lit), [7, 9, 28], night);
    const haze = mix(horizon, upper, 0.35);
    return {
        altitude,
        night,
        sidereal,
        sky: [top, upper, lower, horizon],
        land: [
            mix(haze, toNight([18, 92, 92]), lerp(0.58, 0.42, night)),
            mix(haze, toNight([30, 66, 122]), 0.7),
            mix(horizon, toNight([14, 34, 76]), 0.92),
        ],
        water: [mix(horizon, toNight([10, 112, 150]), 0.5), mix(upper, toNight([4, 70, 116]), 0.62)],
        sun: place(sunAt),
        moon: { ...place(project(sidereal - moon.ra, moon.dec)), phase: wrap360(moon.lon - sun.lon) / 360 },
    };
}

/** The lit part of the Moon as an SVG path in a circle of radius r around 0,0. */
export function moonPath(phase: number, r: number): string {
    const waxing = phase < 0.5;
    const bulge = Math.cos(phase * 2 * Math.PI) * r;
    // Outer limb down one side, then the terminator (a half ellipse) back up.
    const limb = waxing ? 1 : 0;
    const back = bulge > 0 === waxing ? 0 : 1;
    return `M0 ${-r}A${r} ${r} 0 0 ${limb} 0 ${r}A${Math.abs(bulge).toFixed(2)} ${r} 0 0 ${back} 0 ${-r}Z`;
}

/* ------------------------------------------------------- travel in time -- */

/**
 * Sky hours for a list of moments, counted up from the first one's time of
 * day. A wait of many days is folded to one turn of the sky plus the change in
 * time of day, so a quiet week doesn't flash through seven sunsets.
 */
export function foldHours(moments: number[]): number[] {
    const out: number[] = [];
    moments.forEach((ms, i) => {
        if (i === 0) return out.push(hourOfDay(ms));
        const gap = (ms - moments[i - 1]) / HOUR;
        out.push(out[i - 1] + (gap <= 24 ? gap : 24 + (gap % 24)));
    });
    return out;
}

/** Fastest the sky may turn, in hours per second: under one day and night per second. */
export const MAX_TURN = 22;

/**
 * Move `current` toward `target` for one frame. The sky repeats every 24
 * hours, so whole days in the gap are dropped: however far a jump is, the
 * visitor sees one turn at most, never a strobe.
 */
export function chase(current: number, target: number, seconds: number): number {
    const gap = target - current;
    const seen = gap % 24;
    const from = target - seen;
    const ease = seen * (1 - Math.exp(-7 * seconds));
    const limit = MAX_TURN * seconds;
    const next = from + clamp(ease, -limit, limit);
    return Math.abs(target - next) < 0.002 ? target : next;
}

/* ------------------------------------------------------------- wording -- */

const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });

/** What the light will be like, in one sentence someone can plan around. */
export function daylightNote(start: string, end?: string | null): string {
    const s = new Date(start).getTime();
    const e = end ? new Date(end).getTime() : null;
    const { sunrise, sunset } = sunTimes(s);
    const at = clock.format(sunset);
    const sameDay = e !== null && dayNumber(e) === dayNumber(s);
    if (s < sunrise) return 'Starts before sunrise.';
    if (s >= sunset) {
        const mins = Math.round((s - sunset) / 60_000);
        return mins <= 90 ? `Starts after dark. Sunset is at ${at}.` : 'Starts well after dark.';
    }
    if (sameDay && e! > sunset) return `Starts in daylight, ends after dark. Sunset is at ${at}.`;
    if (sameDay) return `Over before dark. Sunset is at ${at}.`;
    return `Starts in daylight. Sunset is at ${at}.`;
}

const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** The wait between two moments, in words. Empty when both are on one day. */
export function waitLabel(from: number, to: number): string {
    const days = dayNumber(to) - dayNumber(from);
    if (days <= 0) return '';
    if (days === 1) return 'The next day';
    const quiet = days - 1;
    if (quiet >= 14) return `${COUNT[Math.round(days / 7)] ?? Math.round(days / 7)} weeks later`;
    return `${COUNT[quiet] ?? quiet} quiet ${quiet === 1 ? 'day' : 'days'}`;
}

/** Christmas in the Philippines runs from September to the Three Kings in January. */
export function isParolSeason(ms: number): boolean {
    const d = new Date(ms + MANILA_OFFSET);
    const month = d.getUTCMonth();
    return month >= 8 || (month === 0 && d.getUTCDate() <= 9);
}

/** The first dusk after a moment: 40 minutes past sunset, when lamps are lit. */
export function nextDusk(ms: number): number {
    const dusk = (day: number) => sunTimes(day).sunset + 40 * 60_000;
    return dusk(ms) > ms ? dusk(ms) : dusk(ms + 86_400_000);
}
