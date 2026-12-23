/**
 * The calendar's header, one scene for each month: what that month is known for
 * in Cebu. Same box as lib/places.ts (1600 wide, ground at y = 260, landmark
 * near x = 1150). SkyPlace.astro draws the layers in order.
 *
 * Fixed dates: Sinulog is the third Sunday of January, Kadaugan sa Mactan is
 * April 27, the province was founded on August 6, Talisay's Halad Inasal is in
 * mid October, and Carcar's fiesta is November 24 and 25.
 */
import { box, dot, n, palm, people, person, places, tree } from './places';
import { random, skyline } from './skyline';

export interface Layer {
    d: string;
    /** A colour from the scene (see SkyPlace.astro), so it follows the hour. */
    as?: 'far' | 'mid' | 'near' | 'haze' | 'floor' | 'leaf' | 'house' | 'pane' | 'block' | 'church' | 'bulb' | 'string';
    /** Its own colour, a little darker at night. */
    color?: string;
    /** A light that comes on at dusk; 0 is first and 3 is last. */
    lit?: number;
    /** Draw the outline, this wide, instead of the inside. */
    line?: number;
    opacity?: number;
    /** Move and scale: x, y, scale. */
    at?: [number, number, number];
    /** Repeat to both sides, for screens wider than the drawing. */
    tile?: boolean;
}

/** A drawing: a month here, or a landmark in lib/landmarks.ts. */
export interface Scene {
    name: string;
    ground: 'street' | 'hill' | 'sea';
    layers: Layer[];
    /** Pools of warm light at night: x, y, width, height. */
    glows: [number, number, number, number][];
}

export const GOLD = '#ffd36e';
export const PINK = '#ef7d9d';
export const RED = '#e5484d';
export const VIOLET = '#b388f5';
export const AQUA = '#6fd3e8';
export const WHITE = '#ffffff';
export const CREAM = '#f6ecd6';
const PARTY = [GOLD, PINK, WHITE, VIOLET, AQUA];

/** Deep enough for the homepage, where the scene fills the screen. */
const GROUND = 'M-3200 261H4800V1400H-3200z';
const { street, hills, itpark, cove } = places;

/* ------------------------------------------------------------------ Parts -- */

export const farHills: Layer = { d: skyline.hills, as: 'far', tile: true };
export const houses: Layer[] = [
    { d: street.houses, as: 'house', tile: true },
    { d: street.roofs, as: 'near', tile: true },
    { d: street.windows.join(''), as: 'pane', tile: true },
    ...street.windows.map((d, lit) => ({ d, lit, tile: true })),
];
export const floor: Layer = { d: GROUND, as: 'floor' };
const flags: Layer[] = [
    { d: street.string, as: 'string', line: 1.4 },
    ...street.flags.map((d, i) => ({ d, color: PARTY[i] })),
];
export const church: Layer[] = [
    { d: street.church, as: 'church' },
    { d: street.churchGlass, lit: 0 },
];
/** The city below, from the Busay hills. */
export const cityBelow: Layer[] = [
    { d: GROUND, as: 'mid' },
    { d: 'M-3200 262C-200 262 200 250 640 249S1300 256 1500 252S3000 250 4800 262z', as: 'far' },
    { d: hills.blocks, as: 'block' },
    { d: skyline.bridge.solid, as: 'near', at: [330, 208, 0.22] },
    ...hills.lights.map((d, lit) => ({ d, lit })),
    { d: hills.ridge, as: 'near' },
];

/** A five-pointed star. */
const star = (x: number, y: number, r: number) => {
    let d = '';
    for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        const q = i % 2 ? r * 0.45 : r;
        d += (i ? 'L' : 'M') + n(x + q * Math.cos(a)) + ' ' + n(y + q * Math.sin(a));
    }
    return d + 'z';
};

/** Where each string starts, far enough out for a very wide screen. */
const starts = (from: number, step: number) =>
    Array.from({ length: Math.ceil((3000 - from) / step) }, (_, i) => from + i * step);

/** A string that hangs from (x, y) to (x + span, y), and points along it. */
const hang = (x: number, y: number, span: number, sag: number) =>
    'M' + x + ' ' + y + 'Q' + (x + span / 2) + ' ' + (y + sag * 2) + ' ' + (x + span) + ' ' + y;
const along = (x: number, y: number, span: number, sag: number, count: number) =>
    Array.from({ length: count }, (_, i) => {
        const t = (i + 0.5) / count;
        return [x + t * span, y + 4 * sag * t * (1 - t)] as const;
    });

/** Parols: star lanterns with a ring and two tails. */
function parols(at: readonly (readonly [number, number])[], r: number): Layer[] {
    const colors = [RED, GOLD, VIOLET, AQUA, PINK];
    const rings = at.map(([x, y]) => dot(x, y, n(r * 1.12))).join('');
    const tails = at
        .map(
            ([x, y]) =>
                'M' +
                n(x - r * 0.5) +
                ' ' +
                n(y + r * 0.8) +
                'l' +
                n(-r * 0.25) +
                ' ' +
                n(r * 0.95) +
                'h' +
                n(r * 0.5) +
                'z' +
                'M' +
                n(x + r * 0.5) +
                ' ' +
                n(y + r * 0.8) +
                'l' +
                n(-r * 0.25) +
                ' ' +
                n(r * 0.95) +
                'h' +
                n(r * 0.5) +
                'z',
        )
        .join('');
    return [
        { d: rings, color: WHITE, opacity: 0.3 },
        { d: tails, color: GOLD },
        ...colors.map((color, c) => ({
            d: at
                .filter((_, i) => i % colors.length === c)
                .map(([x, y]) => star(x, y, r))
                .join(''),
            color,
        })),
        { d: at.map(([x, y]) => star(x, y, r * 0.42)).join(''), as: 'bulb' as const },
    ].filter((layer) => layer.d);
}

const firework = (x: number, y: number, r: number) => {
    let d = '';
    for (let i = 0; i < 14; i++) {
        const a = (i * Math.PI) / 7;
        for (const [far, size] of [
            [0.36, 1.1],
            [0.62, 1.6],
            [0.88, 2.2],
            [1.04, 1.5],
        ])
            d += dot(x + r * far * Math.cos(a), y + r * far * Math.sin(a) + far * far * 5, size);
    }
    return d;
};

/** A cloud, flat underneath. The base runs the same way round as the circles, or it would cut holes. */
const cloud = (x: number, y: number, s: number) =>
    dot(x - 44 * s, y - 14 * s, n(20 * s)) +
    dot(x - 14 * s, y - 28 * s, n(30 * s)) +
    dot(x + 26 * s, y - 22 * s, n(25 * s)) +
    dot(x + 56 * s, y - 12 * s, n(17 * s)) +
    `M${n(x - 46 * s)} ${n(y - 16 * s)}v${n(21 * s)}h${n(104 * s)}v${n(-21 * s)}z`;

/** An upturned temple roof. */
export const eaves = (x: number, y: number, half: number, h: number) =>
    'M' +
    (x - half) +
    ' ' +
    (y - 9) +
    'Q' +
    (x - half + 6) +
    ' ' +
    (y - 1) +
    ' ' +
    (x - half + 14) +
    ' ' +
    y +
    'H' +
    (x + half - 14) +
    'Q' +
    (x + half - 6) +
    ' ' +
    (y - 1) +
    ' ' +
    (x + half) +
    ' ' +
    (y - 9) +
    'Q' +
    (x + half * 0.62) +
    ' ' +
    n(y - h * 0.5) +
    ' ' +
    n(x + half * 0.42) +
    ' ' +
    (y - h) +
    'H' +
    n(x - half * 0.42) +
    'Q' +
    (x - half * 0.62) +
    ' ' +
    n(y - h * 0.5) +
    ' ' +
    (x - half) +
    ' ' +
    (y - 9) +
    'z';

const onion = (x: number, y: number, w: number, h: number) =>
    'M' +
    (x - w) +
    ' ' +
    y +
    'C' +
    n(x - w * 1.75) +
    ' ' +
    n(y - h * 0.5) +
    ' ' +
    n(x - w * 0.25) +
    ' ' +
    n(y - h * 0.55) +
    ' ' +
    x +
    ' ' +
    (y - h) +
    'C' +
    n(x + w * 0.25) +
    ' ' +
    n(y - h * 0.55) +
    ' ' +
    n(x + w * 1.75) +
    ' ' +
    n(y - h * 0.5) +
    ' ' +
    (x + w) +
    ' ' +
    y +
    'z';

export const jeepney = (x: number, y: number): Layer[] => [
    { d: 'M4 -10V-32Q4 -36 9 -37L38 -40L52 -62H196V-10z', color: '#d23c3c', at: [x, y, 1] },
    { d: 'M52 -62L48 -68H200V-62z' + 'M4 -22H196V-17H4z', color: GOLD, at: [x, y, 1] },
    {
        d:
            box(66, -56, 22, 15) +
            box(93, -56, 22, 15) +
            box(120, -56, 22, 15) +
            box(147, -56, 22, 15) +
            'M54 -56h7v15h-16z',
        color: '#fff1cf',
        at: [x, y, 1],
    },
    {
        d:
            box(66, -78, 118, 3) +
            box(68, -78, 2, 11) +
            box(124, -78, 2, 11) +
            box(182, -78, 2, 11) +
            dot(40, -8, 11) +
            dot(164, -8, 11) +
            box(0, -13, 10, 5),
        as: 'near',
        at: [x, y, 1],
    },
    { d: dot(40, -8, 5) + dot(164, -8, 5), color: WHITE, at: [x, y, 1] },
    { d: dot(7, -28, 3.6), as: 'bulb', at: [x, y, 1] },
];

/* ----------------------------------------------------------------- January -- */

function sinulog(): Scene {
    const spots = Array.from({ length: 15 }, (_, i) => [716 + i * 54, i % 2 ? 306 : 292] as const);
    const skirt = (x: number, y: number) => 'M' + (x - 5) + ' ' + (y - 20) + 'h10L' + (x + 15) + ' ' + y + 'h-30z';
    const crown = (x: number, y: number) => 'M' + (x - 9) + ' ' + (y - 37) + 'a9 10 0 0 1 18 0z';
    const body = (x: number, y: number) =>
        dot(x, y - 36, 4.6) +
        box(x - 3.6, y - 32, 7.2, 14) +
        'M' +
        (x - 3) +
        ' ' +
        (y - 29) +
        'l-10 -15l2.6 -1.6l9.6 13z' +
        'M' +
        (x + 3) +
        ' ' +
        (y - 29) +
        'l10 -15l-2.6 -1.6l-9.6 13z';
    const pick = (c: number, of: number, draw: (x: number, y: number) => string) =>
        spots
            .filter((_, i) => i % of === c)
            .map(([x, y]) => draw(x, y))
            .join('');
    const rnd = random(118);
    const confetti = ['', '', '', '', ''];
    for (let i = 0; i < 150; i++) {
        const x = 560 + rnd() * 1040;
        const y = 60 + rnd() * 190;
        confetti[i % 5] +=
            'M' +
            n(x) +
            ' ' +
            n(y) +
            'l' +
            n(3 + rnd() * 3) +
            ' ' +
            n(rnd() * 4 - 2) +
            'l1 3l' +
            n(-4 - rnd() * 2) +
            ' 1z';
    }
    return {
        name: 'Sinulog',
        ground: 'street',
        glows: [[1130, 262, 460, 120]],
        layers: [
            farHills,
            { d: firework(770, 66, 42), lit: 1, color: GOLD },
            { d: firework(990, 42, 50), lit: 0, color: PINK },
            { d: firework(1400, 58, 46), lit: 2, color: AQUA },
            ...church,
            ...houses,
            floor,
            ...flags,
            ...confetti.map((d, i) => ({ d, color: PARTY[i] })),
            { d: people(276, [600, 616, 668, 684, 1500, 1516, 1560]), as: 'near' },
            { d: pick(0, 3, skirt), color: RED },
            { d: pick(1, 3, skirt), color: GOLD },
            { d: pick(2, 3, skirt), color: '#8b5cf6' },
            { d: pick(0, 2, crown), color: GOLD },
            { d: pick(1, 2, crown), color: PINK },
            { d: spots.map(([x, y]) => body(x, y)).join(''), as: 'near' },
        ],
    };
}

/* ---------------------------------------------------------------- February -- */

function temple(): Scene {
    const lanterns = starts(-1380, 260).flatMap((x) => along(x, 96, 260, 15, 4));
    let steps = '';
    for (let i = 0; i < 9; i++) steps += box(1096 - i * 11, 218 + i * 5.2, 16, 3.2);
    return {
        name: 'Lunar New Year at the Taoist Temple',
        ground: 'hill',
        glows: [
            [1230, 190, 210, 80],
            ...lanterns.map(([x, y]) => [x, y + 9, 26, 26] as [number, number, number, number]),
        ],
        layers: [
            ...cityBelow,
            {
                d: tree(1408, 210, 1.05) + tree(1470, 208, 0.9) + palm(1560, 198, 74, 8) + tree(1078, 226, 0.6),
                as: 'leaf',
            },
            { d: steps, color: CREAM },
            // Three roofs over the hall, and a small gate at the top of the steps.
            { d: box(1140, 184, 180, 32) + box(1168, 146, 124, 20) + box(1192, 112, 76, 16), color: CREAM },
            {
                d:
                    [1146, 1172, 1198, 1256, 1282, 1308].map((x) => box(x, 184, 6, 32)).join('') +
                    box(1216, 190, 28, 26) +
                    [1174, 1200, 1254, 1280].map((x) => box(x, 146, 5, 20)).join(''),
                color: '#d23c3c',
            },
            {
                d:
                    box(1152, 192, 20, 12) +
                    box(1204, 192, 10, 12) +
                    box(1248, 192, 8, 12) +
                    box(1288, 192, 20, 12) +
                    box(1184, 150, 14, 10) +
                    box(1262, 150, 14, 10) +
                    box(1210, 115, 40, 8),
                lit: 0,
            },
            { d: eaves(1230, 186, 112, 24) + eaves(1230, 148, 80, 21) + eaves(1230, 114, 54, 22), color: '#23876a' },
            { d: box(1190, 159, 80, 3) + box(1202, 124, 56, 3) + box(1212, 89, 36, 3) + dot(1230, 86, 4), color: GOLD },
            { d: box(1132, 214, 196, 5), color: '#d23c3c' },
            { d: people(214, [1352, 1366]), as: 'near' },
            {
                d: starts(-1380, 260)
                    .map((x) => hang(x, 96, 260, 15))
                    .join(''),
                as: 'string',
                line: 1.3,
            },
            {
                d: lanterns
                    .map(([x, y]) => 'M' + n(x - 8) + ' ' + n(y + 10) + 'a8 7.4 0 1 0 16 0a8 7.4 0 1 0 -16 0z')
                    .join(''),
                color: RED,
            },
            {
                d: lanterns
                    .map(
                        ([x, y]) =>
                            box(x - 3.6, y + 1, 7.2, 2.6) +
                            box(x - 3.6, y + 16.4, 7.2, 2.2) +
                            box(x - 0.8, y + 18, 1.6, 7),
                    )
                    .join(''),
                color: GOLD,
            },
        ],
    };
}

/* ------------------------------------------------------------------- March -- */

const boatAt = (x: number, y: number, s: number, hull: string, stripe: string): Layer[] => [
    { d: cove.boat.hull, color: hull, at: [x, y, s] },
    { d: cove.boat.stripe, color: stripe, at: [x, y, s] },
    { d: cove.boat.rig, color: CREAM, line: 2.2, at: [x, y, s] },
    { d: cove.boat.roof, as: 'near', at: [x, y, s] },
];

function beach(): Scene {
    const parasol = (x: number, y: number) => 'M' + (x - 30) + ' ' + (y - 34) + 'q30 -30 60 0z';
    const stripe = (x: number, y: number) => 'M' + (x - 10) + ' ' + (y - 34) + 'q3 -13 10 -15q7 2 10 15z';
    const pole = (x: number, y: number) => box(x - 1, y - 34, 2, 34);
    const mat = (x: number, y: number) => 'M' + (x + 10) + ' ' + y + 'h36l8 7h-38z';
    return {
        name: 'Summer at the beach',
        ground: 'sea',
        glows: [[1330, 226, 130, 80]],
        layers: [
            { d: cove.island, as: 'far' },
            {
                d: 'M200 1400L560 440C660 330 800 292 960 276S1200 256 1360 252S2400 240 4800 238V1400z',
                color: '#8edbe0',
                opacity: 0.55,
            },
            {
                d: 'M280 1400L640 440C730 336 850 298 1000 281S1230 262 1380 257S2400 246 4800 244V1400z',
                color: '#f5e1b5',
            },
            { d: 'M1290 262V226h84v36z', color: '#c99a5b' },
            { d: 'M1276 230L1332 190L1388 230z', color: '#a8743b' },
            { d: box(1312, 236, 14, 12) + box(1340, 236, 14, 12), lit: 0 },
            {
                d:
                    palm(1262, 266, 104, -16) +
                    palm(1428, 262, 118, 14) +
                    palm(1500, 258, 84, -8) +
                    palm(1580, 256, 104, 12),
                as: 'leaf',
            },
            { d: pole(1110, 292) + pole(1200, 286) + pole(1010, 312), as: 'near' },
            { d: parasol(1110, 292), color: RED },
            { d: stripe(1110, 292) + stripe(1010, 312), color: WHITE },
            { d: parasol(1200, 286), color: GOLD },
            { d: stripe(1200, 286), color: WHITE },
            { d: parasol(1010, 312), color: '#8b5cf6' },
            { d: stripe(1010, 312), color: WHITE },
            { d: mat(1110, 288) + mat(1010, 308), color: AQUA },
            { d: mat(1200, 282), color: PINK },
            { d: people(290, [1060, 1074, 1162]) + people(276, [1254]), as: 'near' },
            ...boatAt(560, 282, 0.9, WHITE, '#1157a6'),
            ...boatAt(790, 272, 0.66, GOLD, RED),
        ],
    };
}

/* ------------------------------------------------------------------- April -- */

function mactan(): Scene {
    const hull = 'M-40 -14Q-36 12 -20 12H22Q36 10 44 -14H32V-4H-24V-14z';
    const sails =
        'M-22 -66H6Q14 -48 6 -28H-22Q-13 -46 -22 -66zM12 -54H32Q38 -42 32 -26H12Q18 -40 12 -54zM-40 -46H-27Q-22 -36 -27 -24H-40Q-35 -35 -40 -46z';
    const masts = box(-9, -74, 2.4, 72) + box(21, -62, 2.4, 60) + box(-34, -54, 2.2, 44);
    const cross = box(-9.2, -58, 2.8, 20) + box(-14, -51, 12, 2.8);
    const ship = (x: number, y: number, s: number): Layer[] => [
        { d: masts, as: 'near', at: [x, y, s] },
        { d: sails, color: CREAM, at: [x, y, s] },
        { d: cross, color: RED, at: [x, y, s] },
        { d: hull, color: '#7a4a2c', at: [x, y, s] },
    ];
    // Lapulapu, with his shield and kampilan.
    const hero =
        'M-13 0L-10 -36H-1L-3 0zM4 0L2 -36H10L15 0z' +
        'M-12 -31L-10 -46H10L12 -29Q0 -20 -12 -31z' +
        'M-10 -42L-15 -66Q0 -73 15 -66L10 -42z' +
        dot(0, -77, 6.4) +
        'M-7 -79v3h13l6 1l-5 -5q-7 -8 -14 0z' +
        'M-14 -67L-24 -50L-20 -35L-15 -37L-17 -49L-9 -60z' +
        'M14 -67L22 -50L16 -40L12 -44L15 -50L9 -58z';
    const sword = 'M-22 -38h5.4L-12 1l-6 5z' + box(-24, -40, 10, 2.6);
    const shield = 'M13 -60q8 -5 16 0V-22q-8 11 -16 0z';
    return {
        name: 'Kadaugan sa Mactan',
        ground: 'sea',
        glows: [[1150, 180, 170, 130]],
        layers: [
            { d: cove.island, as: 'far' },
            ...ship(420, 262, 0.72),
            ...ship(585, 262, 0.92),
            ...ship(740, 260, 0.6),
            { d: 'M560 1400L800 440C850 318 930 280 1040 268S1290 258 1420 256S2600 248 4800 246V1400z', as: 'near' },
            {
                d:
                    palm(1310, 262, 84, 9) +
                    palm(1372, 260, 104, -12) +
                    palm(1480, 257, 78, 8) +
                    palm(1560, 256, 96, -9),
                as: 'leaf',
            },
            { d: 'M1100 272h100l-7 -12h-86zM1112 260h76l-6 -40h-64zM1108 220h84v-6h-84z', color: CREAM },
            { d: box(1132, 232, 36, 14), color: GOLD },
            { d: hero, color: '#8d5a34', at: [1150, 214, 1.22] },
            { d: shield, color: '#b9793f', at: [1150, 214, 1.22] },
            { d: sword, color: GOLD, at: [1150, 214, 1.22] },
            ...[1010, 1050, 1236, 1276].flatMap((x, i): Layer[] => [
                { d: box(x, 214, 2.4, 60), as: 'near' },
                { d: 'M' + (x + 2) + ' 215q12 -5 22 0t14 0v18q-8 5 -16 0t-20 0z', color: PARTY[[1, 0, 3, 4][i]] },
            ]),
            { d: people(292, [960, 976, 1022, 1070, 1086, 1214, 1230, 1262, 1330, 1346]), as: 'near' },
            ...boatAt(690, 300, 1.05, GOLD, RED),
        ],
    };
}

/* --------------------------------------------------------------------- May -- */

function santacruzan(): Scene {
    const at = [742, 872, 1002, 1132, 1262, 1392];
    const arch = (x: number) => 'M' + (x - 32) + ' 300V252a32 34 0 0 1 64 0V300';
    const blooms = (x: number, from: number) => {
        let d = '';
        for (let i = from; i < 15; i += 3) {
            const a = Math.PI + (i * Math.PI) / 14;
            d += dot(x + 32 * Math.cos(a), 252 + 34 * Math.sin(a), 6.2);
        }
        for (let y = 264 + from * 8; y < 298; y += 24) d += dot(x - 32, y, 5) + dot(x + 32, y, 5);
        return d;
    };
    const gown = (x: number) =>
        'M' + (x - 5) + ' 274h10Q' + (x + 8) + ' 292 ' + (x + 19) + ' 303h-38Q' + (x - 8) + ' 292 ' + (x - 5) + ' 274z';
    const woman = (x: number) => dot(x, 260, 4.8) + box(x - 4, 264, 8, 11) + box(x - 9, 267, 18, 3);
    const gowns = [WHITE, AQUA, VIOLET, WHITE, GOLD, PINK];
    return {
        name: 'Santacruzan',
        ground: 'street',
        glows: [[1130, 262, 460, 120]],
        layers: [
            farHills,
            ...church,
            ...houses,
            floor,
            { d: at.map(arch).join(''), color: '#3f9d6b', line: 5 },
            { d: at.map((x) => blooms(x, 0)).join(''), color: PINK },
            { d: at.map((x) => blooms(x, 1)).join(''), color: WHITE },
            { d: at.map((x) => blooms(x, 2)).join(''), color: '#ff9e5e' },
            ...at.map((x, i) => ({ d: gown(x), color: gowns[i] })),
            {
                d:
                    at.map(woman).join('') +
                    at.flatMap((x) => [person(x - 42, 304, 30), person(x + 42, 304, 30)]).join(''),
                as: 'near',
            },
            {
                d: at.map((x) => 'M' + (x - 5) + ' 257l-1 -6l3.4 2.4l2.6 -4l2.6 4l3.4 -2.4l-1 6z').join(''),
                color: GOLD,
            },
            { d: people(306, [560, 590, 640, 1470, 1500, 1548]), as: 'near' },
            { d: [560, 590, 640, 1470, 1500, 1548].map((x) => dot(x + 9, 286, 2.6)).join(''), as: 'bulb' },
        ],
    };
}

/* -------------------------------------------------------------------- June -- */

function fireTrees(): Scene {
    const rnd = random(606);
    let trunks = '';
    const crown = ['', ''];
    let petals = '';
    for (const [x, y, s] of [
        [1016, 246, 1.0],
        [1424, 212, 1.5],
        [1560, 200, 1.2],
        [860, 306, 0.72],
        [1088, 226, 0.7],
    ]) {
        trunks +=
            'M' +
            n(x - 3 * s) +
            ' ' +
            y +
            'Q' +
            n(x - 1 * s) +
            ' ' +
            n(y - 24 * s) +
            ' ' +
            n(x - 24 * s) +
            ' ' +
            n(y - 46 * s) +
            'l3 -1Q' +
            n(x + 2 * s) +
            ' ' +
            n(y - 32 * s) +
            ' ' +
            n(x + 1 * s) +
            ' ' +
            n(y - 50 * s) +
            'h3Q' +
            n(x + 4 * s) +
            ' ' +
            n(y - 32 * s) +
            ' ' +
            n(x + 24 * s) +
            ' ' +
            n(y - 47 * s) +
            'l3 1Q' +
            n(x + 5 * s) +
            ' ' +
            n(y - 24 * s) +
            ' ' +
            n(x + 4 * s) +
            ' ' +
            y +
            'z';
        for (let i = 0; i < 17; i++) {
            const t = (i / 16) * 2 - 1;
            crown[i % 3 === 1 ? 1 : 0] += dot(
                x + t * 44 * s,
                y - (50 + 17 * (1 - t * t)) * s + rnd() * 8 * s - 4 * s,
                n((8 + 4 * (1 - t * t)) * s),
            );
        }
        for (let i = 0; i < 26; i++)
            petals += dot(x + (rnd() - 0.5) * 104 * s, y - 3 + rnd() * 26, n(1.1 + rnd() * 1.1));
        for (let i = 0; i < 6; i++) petals += dot(x + (rnd() - 0.5) * 90 * s, y - rnd() * 40 * s, 1.7);
    }
    return {
        name: 'Fire trees above the city',
        ground: 'hill',
        glows: [[1282, 196, 110, 60]],
        layers: [
            ...cityBelow,
            { d: trunks, as: 'near' },
            { d: crown[0], color: '#e2402a' },
            { d: crown[1], color: '#ff7a3d' },
            {
                d: hills.deck.slice(0, hills.deck.indexOf('l64 -25l64 25z') + 14) + people(213, [1158, 1171]),
                as: 'near',
            },
            { d: petals, color: '#ff6a3a' },
        ],
    };
}

/* -------------------------------------------------------------------- July -- */

function rain(): Scene {
    const rnd = random(707);
    let drops = '';
    for (let i = 0; i < 900; i++) {
        const x = -1400 + rnd() * 4400;
        const y = -60 + rnd() * 360;
        const l = 9 + rnd() * 10;
        drops += 'M' + n(x) + ' ' + n(y) + 'l' + n(-l * 0.28) + ' ' + n(l);
    }
    const canopy = (x: number, y: number) =>
        'M' + (x - 21) + ' ' + (y - 33) + 'a21 19 0 0 1 42 0q-5 -4 -10.5 0q-5 -4 -10.5 0q-5 -4 -10.5 0q-5 -4 -10.5 0z';
    const walkers = [620, 700, 772, 866, 1330, 1404, 1478] as const;
    const colors = [RED, GOLD, VIOLET, AQUA, PINK, GOLD, RED];
    return {
        name: 'Rainy season',
        ground: 'street',
        glows: [
            [1010, 286, 110, 40],
            [1130, 262, 380, 90],
        ],
        layers: [
            farHills,
            {
                d: [-1100, -640, -180, 240, 640, 1010, 1420, 1800, 2260, 2700]
                    .map((x, i) => cloud(x, 62 + (i % 3) * 18, 1.5 + (i % 2) * 0.5))
                    .join(''),
                color: '#7f8db3',
                opacity: 0.62,
            },
            ...houses,
            floor,
            {
                d: 'M540 312a90 6 0 1 0 180 0a90 6 0 1 0 -180 0zM1290 314a110 6 0 1 0 220 0a110 6 0 1 0 -220 0zM960 316a120 6 0 1 0 240 0a120 6 0 1 0 -240 0z',
                color: '#a9c4ee',
                opacity: 0.4,
            },
            // On its way to the left.
            ...jeepney(985, 312),
            {
                d: walkers
                    .map((x, i) => person(x, i % 2 ? 308 : 300, 30) + box(x - 0.9, (i % 2 ? 308 : 300) - 50, 1.8, 26))
                    .join(''),
                as: 'near',
            },
            ...walkers.map((x, i) => ({ d: canopy(x, i % 2 ? 308 : 300), color: colors[i] })),
            { d: drops, color: WHITE, line: 1.2, opacity: 0.42 },
        ],
    };
}

/* ------------------------------------------------------------------ August -- */

function capitol(): Scene {
    let glass = '';
    let columns = '';
    for (let x = 936; x < 1366; x += 22) {
        if (x > 1080 && x < 1212) continue;
        glass += box(x, 206, 10, 13) + box(x, 232, 10, 16);
    }
    for (let x = 1098; x <= 1196; x += 19.4) columns += box(x, 192, 5.4, 60);
    const poles = [860, 1440, 700, 1600];
    return {
        name: "The Capitol, for the province's founding day",
        ground: 'street',
        glows: [[1150, 214, 330, 130]],
        layers: [
            farHills,
            {
                d: [40, 150, 270, 390, 500, 610].map((x, i) => tree(x, 264, 1.1 + (i % 3) * 0.16)).join(''),
                as: 'leaf',
                tile: true,
            },
            floor,
            { d: box(922, 196, 456, 68) + box(1084, 176, 132, 88) + box(1114, 150, 72, 28), as: 'church' },
            { d: 'M1112 150a38 42 0 0 1 76 0zM1144 110h12v-14h-12zM1141 97h18l-9 -11z', as: 'church' },
            { d: box(914, 190, 472, 7) + box(1076, 170, 148, 7) + box(1106, 146, 88, 5) + columns, color: '#fff8e8' },
            {
                d: glass + [1120, 1134, 1148, 1162, 1174].map((x) => box(x, 156, 7, 14)).join(''),
                as: 'near',
                opacity: 0.4,
            },
            {
                d:
                    glass +
                    [1120, 1134, 1148, 1162, 1174].map((x) => box(x, 156, 7, 14)).join('') +
                    box(1140, 222, 20, 40),
                lit: 0,
            },
            { d: 'M1070 264h160l12 10h-184z', color: '#fff8e8' },
            { d: box(1149, 62, 2, 26) + poles.map((x) => box(x, 176, 2.6, 96)).join(''), as: 'near' },
            { d: 'M1151 62q9 -4 17 0t11 0v13q-7 4 -13 0t-15 0z', color: GOLD },
            ...poles.map((x, i) => ({
                d: 'M' + (x + 3) + ' 178h26v52l-13 -9l-13 9z',
                color: [VIOLET, VIOLET, GOLD, GOLD][i],
            })),
            { d: palm(812, 268, 92, -8) + palm(1492, 268, 98, 9), as: 'leaf' },
            { d: people(292, [760, 776, 900, 1000, 1016, 1100, 1190, 1206, 1300, 1390, 1404]), as: 'near' },
        ],
    };
}

/* --------------------------------------------------------------- September -- */

function firstParols(): Scene {
    const up = [...along(900, 142, 230, 18, 4), ...along(1130, 142, 230, 18, 4), ...along(1360, 142, 240, 18, 4)];
    const next: [number, number] = [842, 178];
    return {
        name: 'The first parols go up',
        ground: 'street',
        glows: [...up.map(([x, y]) => [x, y + 14, 40, 40] as [number, number, number, number]), [1130, 262, 420, 100]],
        layers: [
            farHills,
            ...houses,
            floor,
            {
                d: hang(900, 142, 230, 18) + hang(1130, 142, 230, 18) + hang(1360, 142, 240, 18),
                as: 'string',
                line: 1.5,
            },
            ...parols([...up.map(([x, y]) => [x, y + 14] as const), next], 14),
            // Someone on a ladder, with the next one in hand.
            {
                d:
                    'M800 302L822 186l3 0.6L804 302zM842 302L829 186l3 -0.5L846 302z' +
                    [284, 266, 248, 230, 212].map((y, i) => box(804 + i * 3.6, y, 38 - i * 5.6, 2.4)).join(''),
                as: 'near',
            },
            { d: person(824, 226, 36) + 'M825 206l14 -14l2.4 2.2l-13 15z', as: 'near' },
            { d: person(778, 304, 30) + 'M720 304v-22h44v22z', as: 'near' },
            ...parols(
                [
                    [732, 276],
                    [752, 274],
                ],
                9,
            ),
            { d: people(296, [960, 976, 1100, 1240, 1256, 1272, 1400]), as: 'near' },
        ],
    };
}

/* ----------------------------------------------------------------- October -- */

function lechon(): Scene {
    const pig =
        'M-46 -8Q-44 -22 -20 -23H22Q34 -24 42 -19L45 -26L51 -18Q58 -15 60 -10L68 -9V-1L58 1Q50 8 34 8L38 18H31L25 9H-22L-28 18H-35L-33 7Q-46 4 -46 -8z' +
        'M-45 -12q-10 -4 -7 -11q5 -3 5 3q-4 0 1 5z';
    const crackle = 'M-34 -14Q-10 -19 24 -17L30 -12Q0 -14 -32 -9z';
    const pits: [number, number, number][] = [
        [1020, 268, 1.12],
        [1232, 268, 1.12],
    ];
    const smoke = pits
        .flatMap(([x]) => [x - 18, x + 26])
        .map((x) => 'M' + x + ' 232q-16 -22 0 -44t4 -46t10 -44')
        .join('');
    return {
        name: 'Lechon, for Halad Inasal in Talisay',
        ground: 'street',
        glows: pits.map(([x]) => [x, 292, 130, 62] as [number, number, number, number]),
        layers: [
            farHills,
            {
                d:
                    [60, 200, 330, 470, 600]
                        .map((x, i) => (i % 2 ? palm(x, 264, 96, i * 3 - 6) : tree(x, 264, 1.2)))
                        .join('') +
                    palm(1440, 264, 118, -14) +
                    palm(1512, 264, 92, 9),
                as: 'leaf',
                tile: true,
            },
            floor,
            // The shed.
            { d: box(884, 186, 5, 96) + box(1366, 186, 5, 96) + box(1122, 180, 5, 88), color: '#8a5f36' },
            { d: 'M850 192L920 138H1334L1404 192z', color: '#a8743b' },
            {
                d: [156, 170, 183].map((y, i) => box(898 - i * 18, y, 458 + i * 36, 2)).join(''),
                as: 'near',
                opacity: 0.3,
            },
            { d: Array.from({ length: 9 }, (_, i) => dot(910 + i * 54, 199 + (i % 2) * 3, 2.6)).join(''), as: 'bulb' },
            { d: smoke, color: WHITE, line: 7, opacity: 0.2 },
            ...pits.flatMap(([x, y, s]): Layer[] => [
                { d: box(x - 80, 300, 160, 12), as: 'near' },
                {
                    d: Array.from({ length: 15 }, (_, i) => dot(x - 70 + i * 10, 300 - (i % 3), 5)).join(''),
                    color: '#ff6a2b',
                },
                { d: Array.from({ length: 8 }, (_, i) => dot(x - 62 + i * 18, 299, 2.6)).join(''), color: '#ffd36e' },
                { d: box(-92, -9, 184, 4), color: '#c99a5b', at: [x, y, s] },
                { d: pig, color: '#b5531c', at: [x, y, s] },
                { d: crackle, color: '#ee9a45', at: [x, y, s] },
                {
                    d:
                        'M' +
                        (x - 92) +
                        ' 308L' +
                        (x - 86) +
                        ' 254h3l5 54zM' +
                        (x + 84) +
                        ' 308L' +
                        (x + 90) +
                        ' 254h3l5 54z',
                    as: 'near',
                },
            ]),
            {
                d:
                    person(1126, 306, 38) +
                    person(900, 306, 38) +
                    person(1352, 306, 38) +
                    people(296, [700, 716, 780, 1450, 1466, 1530]),
                as: 'near',
            },
        ],
    };
}

/* ---------------------------------------------------------------- November -- */

function carcar(): Scene {
    const bulbs = starts(-1380, 260);
    let pillars = '';
    for (const x of [852, 872, 892, 912, 932]) pillars += box(x - 2, 254, 4.4, 40);
    return {
        name: "Carcar's fiesta",
        ground: 'street',
        glows: [
            [1160, 206, 260, 130],
            [892, 280, 110, 50],
        ],
        layers: [
            farHills,
            ...houses,
            // St. Catherine's, with its two onion domes.
            {
                d:
                    box(1080, 150, 44, 114) +
                    box(1196, 150, 44, 114) +
                    box(1120, 176, 80, 88) +
                    'M1118 178L1160 142L1202 178z',
                as: 'church',
            },
            {
                d:
                    box(1076, 146, 52, 6) +
                    box(1192, 146, 52, 6) +
                    box(1078, 200, 48, 3) +
                    box(1194, 200, 48, 3) +
                    box(1118, 176, 84, 4),
                color: '#fff8e8',
            },
            { d: onion(1102, 146, 17, 44) + onion(1218, 146, 17, 44), color: '#c4552f' },
            {
                d:
                    [1102, 1218].map((x) => box(x - 1, 84, 2, 20) + box(x - 5, 89, 10, 2)).join('') +
                    box(1159, 124, 2, 20) +
                    box(1155, 129, 10, 2),
                as: 'near',
            },
            {
                d:
                    [1102, 1218]
                        .map(
                            (x) => 'M' + (x - 7) + ' 190v-19q7 -11 14 0v19z' + 'M' + (x - 6) + ' 240v-18q6 -9 12 0v18z',
                        )
                        .join('') +
                    'M1146 264v-34q14 -20 28 0v34z' +
                    dot(1160, 194, 9),
                as: 'near',
                opacity: 0.4,
            },
            {
                d:
                    [1102, 1218]
                        .map(
                            (x) => 'M' + (x - 7) + ' 190v-19q7 -11 14 0v19z' + 'M' + (x - 6) + ' 240v-18q6 -9 12 0v18z',
                        )
                        .join('') +
                    'M1146 264v-34q14 -20 28 0v34z' +
                    dot(1160, 194, 9),
                lit: 0,
            },
            floor,
            // The rotunda in the plaza.
            { d: 'M828 304h128l-6 -10h-116z' + pillars + box(842, 249, 100, 6), color: '#fff8e8' },
            {
                d: 'M834 250L866 226H918L950 250z' + box(872, 212, 40, 15) + 'M864 213L892 194L920 213z',
                color: '#c4552f',
            },
            { d: box(878, 216, 28, 8), lit: 1 },
            { d: bulbs.map((x) => hang(x, 116, 260, 16)).join(''), as: 'string', line: 1.2 },
            {
                d: bulbs
                    .flatMap((x) => along(x, 116, 260, 16, 13))
                    .map(([x, y]) => dot(x, y + 2, 2.5))
                    .join(''),
                as: 'bulb',
            },
            { d: people(298, [700, 716, 780, 996, 1012, 1060, 1130, 1146, 1190, 1290, 1306, 1322, 1420]), as: 'near' },
        ],
    };
}

/* ---------------------------------------------------------------- December -- */

function christmas(): Scene {
    const strings = [...starts(-1460, 280).filter((x) => x < 1060), ...starts(1240, 280)];
    const hung = strings.flatMap((x) => along(x, 118, 280, 18, 3).map(([px, py]) => [px, py + 15] as const));
    let tree5 = '';
    for (let i = 0; i < 6; i++) {
        const top = 88 + i * 28;
        const w = 22 + i * 14.5;
        tree5 +=
            'M1150 ' +
            (top - 6) +
            'L' +
            n(1150 + w) +
            ' ' +
            (top + 38) +
            'Q1150 ' +
            (top + 50) +
            ' ' +
            n(1150 - w) +
            ' ' +
            (top + 38) +
            'z';
    }
    const balls = ['', '', ''];
    let lights = '';
    for (let i = 1; i < 6; i++) {
        const y = 100 + i * 28;
        const w = 12 + i * 14;
        for (let k = 0; k <= i + 2; k++) {
            const t = (k / (i + 2)) * 2 - 1;
            balls[(k + i) % 3] += dot(1150 + t * w, y + 9 * (1 - t * t), 3.8);
        }
        for (let k = 0; k < 4 + i * 2; k++) {
            const t = ((k + 0.5) / (4 + i * 2)) * 2 - 1;
            lights += dot(1150 + t * (w - 4), y - 12 + 8 * (1 - t * t), 1.9);
        }
    }
    let jets = '';
    for (const x of [1040, 1062, 1238, 1260])
        jets += 'M' + x + ' 280q' + (x < 1150 ? 12 : -12) + ' -40 ' + (x < 1150 ? 26 : -26) + ' 0';
    return {
        name: 'Christmas at Fuente Osmeña',
        ground: 'street',
        glows: [[1150, 180, 230, 170], ...hung.map(([x, y]) => [x, y, 42, 42] as [number, number, number, number])],
        layers: [
            { d: itpark.towers, as: 'haze', tile: true, at: [0, 60, 1] },
            { d: itpark.trees, as: 'leaf', tile: true },
            floor,
            { d: strings.map((x) => hang(x, 118, 280, 18)).join(''), as: 'string', line: 1.5 },
            { d: [780, 1060, 1240, 1520].map((x) => box(x - 1.3, 116, 2.6, 160)).join(''), as: 'near' },
            { d: tree5, color: '#1f7a54' },
            { d: tree5.replace(/Q1150 [\d.]+ /g, 'L1150 104 '), as: 'near', opacity: 0.12 },
            { d: balls[0], color: RED },
            { d: balls[1], color: GOLD },
            { d: balls[2], color: WHITE },
            { d: lights, as: 'bulb' },
            { d: star(1150, 74, 17), color: GOLD },
            { d: star(1150, 74, 8), as: 'bulb' },
            ...parols(hung, 15),
            // The fountain around it.
            { d: jets, color: '#cfeaff', line: 2.6, opacity: 0.8 },
            { d: 'M1000 280a150 11 0 1 0 300 0a150 11 0 1 0 -300 0z', color: '#8fc5ee' },
            { d: 'M1000 280a150 11 0 0 0 300 0v11a150 11 0 0 1 -300 0z', color: '#fff8e8' },
            {
                d:
                    people(306, [850, 866, 880, 946, 1010, 1080, 1096, 1190, 1310, 1326, 1390, 1404]) +
                    people(296, [640, 656, 740, 1470]),
                as: 'near',
            },
        ],
    };
}

const scenes = [
    sinulog,
    temple,
    beach,
    mactan,
    santacruzan,
    fireTrees,
    rain,
    capitol,
    firstParols,
    lechon,
    carcar,
    christmas,
];
const drawn: Scene[] = [];

/** The scene for a month, 1 to 12. Drawn when first asked for. */
export const monthScene = (month: number): Scene => (drawn[month] ??= scenes[month - 1]());

/** One date's mark on the homepage, 24 by 30: `lamp` is filled and `tail` is a line. */
export interface MonthMark {
    lamp: string;
    tail: string;
}

const parol: MonthMark = {
    lamp: 'M12 1l3.1 7 7.4.7-5.6 5 1.7 7.4L12 17.2 5.4 21.1l1.7-7.4-5.6-5L8.9 8z',
    tail: 'M7 19l-2 9M17 19l2 9',
};
const ring = (r: number, count: number, draw: (x: number, y: number, a: number) => string) =>
    Array.from({ length: count }, (_, i) => {
        const a = (i / count) * 2 * Math.PI - Math.PI / 2;
        return draw(12 + r * Math.cos(a), 14 + r * Math.sin(a), a);
    }).join('');

const marks: MonthMark[] = [
    // A banderita.
    { lamp: 'M4 5h16l-8 20z', tail: 'M1 5h22' },
    // A lantern.
    { lamp: 'M12 5c6 0 9.5 3 9.5 7.5S18 20 12 20 2.5 17 2.5 12.5 6 5 12 5z', tail: 'M8.5 3h7M12 21v7' },
    // The summer sun.
    {
        lamp: dot(12, 14, 5.4),
        tail: ring(8.4, 8, (x, y, a) => `M${n(x)} ${n(y)}l${n(2.4 * Math.cos(a))} ${n(2.4 * Math.sin(a))}`),
    },
    // Lapulapu's shield.
    { lamp: 'M4 4q8-4 16 0v11q0 8-8 12q-8-4-8-12z', tail: '' },
    // A flower.
    { lamp: ring(5.6, 5, (x, y) => dot(n(x), n(y), 4.4)), tail: '' },
    // A fire tree.
    { lamp: 'M1 15q0-6 6-7q4-5 9-2q7 1 7 9z', tail: 'M12 15v12M12 22l-5-6M12 22l5-6' },
    // Rain.
    { lamp: 'M12 2q8 10 8 16a8 8 0 0 1-16 0q0-6 8-16z', tail: '' },
    // The province's flag.
    { lamp: 'M5 4h17l-5 5.5 5 5.5H5z', tail: 'M5 3v25' },
    parol,
    // Lechon.
    {
        lamp: 'M2.5 13q0-5.5 6-5.5h6.5l2-3 2 3.5q2 1 2.8 3.5H24v4h-2.2q-1 2.5-4 3v4h-3v-4H9v4H6v-4.5q-3.5-1-3.5-5z',
        tail: '',
    },
    // A church dome.
    { lamp: 'M5 26v-6C0 14.5 10 13 12 7c2 6 12 7.5 7 13v6z', tail: 'M12 1.5v6M9.7 3.5h4.6' },
    parol,
];

/** The mark for a month, 1 to 12. */
export const monthMark = (month: number): MonthMark => marks[month - 1];
