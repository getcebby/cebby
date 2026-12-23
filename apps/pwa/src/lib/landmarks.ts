/**
 * A Cebu landmark for each of the smaller pages, picked for what the page is
 * for. Same box and same layers as lib/months.ts; SkyPlace.astro draws them.
 */
import { AQUA, CREAM, GOLD, PINK, RED, VIOLET, WHITE, church, eaves, farHills, floor, houses, jeepney } from './months';
import type { Layer, Scene } from './months';
import { box, dot, n, palm, people, person, places, tree } from './places';
import { random } from './skyline';

const STONE = '#d9ccab';
const TILE = '#b5563a';
const WOOD = '#9a6a3f';

/* ------------------------- How Cebby verifies events: Fort San Pedro, the gate -- */

function fort(): Scene {
    const crenels = Array.from({ length: 21 }, (_, i) => box(888 + i * 25.4, 180, 15, 11)).join('');
    const turret = (x: number) =>
        box(x - 17, 150, 34, 46) + 'M' + (x - 22) + ' 151q22 -34 44 0z' + box(x - 1.5, 124, 3, 12);
    const courses = [206, 222, 238].map((y) => box(882, y, 536, 1.6)).join('');
    return {
        name: 'Fort San Pedro',
        ground: 'street',
        glows: [
            [1150, 236, 170, 90],
            [900, 180, 80, 60],
            [1400, 180, 80, 60],
        ],
        layers: [
            farHills,
            {
                d: [60, 190, 330, 480, 610, 740]
                    .map((x, i) => (i % 2 ? palm(x, 264, 92, i * 3 - 8) : tree(x, 264, 1.2)))
                    .join(''),
                as: 'leaf',
                tile: true,
            },
            floor,
            { d: 'M872 264L890 190H1410L1428 264z' + crenels + turret(900) + turret(1400), color: STONE },
            { d: courses + box(886, 194, 528, 3) + 'M897 172h6v14h-6zM1397 172h6v14h-6z', as: 'near', opacity: 0.28 },
            // The gate, with the coat of arms above it.
            { d: box(1088, 164, 124, 100) + 'M1080 165L1150 130L1220 165z', color: CREAM },
            { d: box(1080, 163, 140, 5) + box(1096, 168, 8, 96) + box(1196, 168, 8, 96), color: STONE },
            { d: 'M1122 264v-46q28 -34 56 0v46z', as: 'near' },
            { d: 'M1130 264v-42q20 -26 40 0v42z', lit: 0 },
            { d: 'M1141 146h18v12q0 8 -9 11q-9 -3 -9 -11z', color: RED },
            { d: 'M1143 143l2 -7l5 4l5 -4l2 7z', color: GOLD },
            { d: box(1399, 88, 2.2, 38), as: 'near' },
            { d: 'M1401 89q10 -4 19 0t13 0v15q-8 4 -14 0t-18 0z', color: VIOLET },
            { d: palm(838, 268, 104, -8) + palm(1470, 268, 112, 10) + palm(1530, 266, 84, -7), as: 'leaf' },
            // A guard on each side of the gate, and people on their way in.
            {
                d: person(1110, 270, 34) + person(1190, 270, 34) + people(294, [980, 996, 1060, 1236, 1252, 1330]),
                as: 'near',
            },
        ],
    };
}

/* ------------------------------------------------ Changelog: Colon Street -- */

function colon(): Scene {
    const rnd = random(1961);
    const tones = ['', ''];
    let glass = '';
    const lights = ['', '', ''];
    let awnings = '';
    const signs = ['', '', '', ''];
    let x = 0;
    let k = 0;
    while (x < 1600) {
        const width = 74 + Math.round(rnd() * 40);
        const w = 1600 - x - width < 74 ? 1600 - x : width;
        const floors = 2 + Math.floor(rnd() * 3);
        const top = 236 - floors * 25;
        tones[k % 2] += box(x, top, w, 264 - top) + box(x - 2, top - 5, w + 4, 6);
        const cols = Math.floor((w - 10) / 17);
        for (let f = 0; f < floors; f++)
            for (let c = 0; c < cols; c++) {
                const pane = box(x + 8 + c * 17, top + 8 + f * 25, 10, 13);
                glass += pane;
                if (rnd() < 0.6) lights[Math.floor(rnd() * 3)] += pane;
            }
        awnings += 'M' + (x + 4) + ' 236h' + (w - 8) + 'l5 9h' + -(w + 2) + 'z';
        lights[0] += box(x + 10, 247, w - 20, 16);
        if (k % 2) signs[(k >> 1) % 4] += box(x + w - 6, top + 6, 13, floors * 19);
        x += w;
        k++;
    }
    return {
        name: 'Colon Street',
        ground: 'street',
        glows: [
            [1150, 236, 150, 110],
            [760, 268, 260, 60],
        ],
        layers: [
            { d: tones[0], as: 'house', tile: true },
            { d: tones[1], as: 'far', tile: true },
            { d: glass, as: 'pane', tile: true },
            ...lights.map((d, lit) => ({ d, lit, tile: true })),
            { d: awnings, color: GOLD, tile: true },
            { d: signs[0], color: PINK, tile: true },
            { d: signs[1], color: AQUA, tile: true },
            { d: signs[2], color: VIOLET, tile: true },
            { d: signs[3], color: RED, tile: true },
            floor,
            // The obelisk that marks the street.
            { d: 'M1108 284h84v-10h-84zM1118 275h64v-10h-64zM1130 266h40v-24h-40z', color: STONE },
            { d: 'M1136 243L1143 128L1150 112L1157 128L1164 243z', color: CREAM },
            { d: 'M1150 112L1157 128L1164 243H1150z', as: 'near', opacity: 0.16 },
            { d: box(1137, 247, 26, 14), color: GOLD },
            ...jeepney(770, 308),
            { d: people(292, [600, 616, 690, 1010, 1026, 1076, 1226, 1242, 1300, 1390, 1406]), as: 'near' },
        ],
    };
}

/* ------------------------------------------- Brand: the guitar makers of Mactan -- */

function guitars(): Scene {
    const body = 'M0 33C9 33 12 41 8.5 49C15 55 15 73 0 73S-15 55 -8.5 49C-12 41 -9 33 0 33z';
    const neck = box(-3.4, 0, 6.8, 9) + box(-1.7, 8, 3.4, 40) + box(-5, 63, 10, 2.4) + dot(0, 51, 3.6);
    const woods = ['#e0a458', '#b5642f', '#8a4a2a', '#e8bd7a', '#c97b3a', '#7a3f2a', '#e0a458'];
    const hung = woods.map((color, i): [string, number] => [color, 966 + i * 61]);
    return {
        name: 'The guitar makers of Mactan',
        ground: 'street',
        glows: [[1150, 214, 260, 90]],
        layers: [
            farHills,
            {
                d: [70, 210, 350, 500, 640, 780]
                    .map((x, i) => (i % 2 ? tree(x, 264, 1.15) : palm(x, 264, 98, 8 - i * 3)))
                    .join(''),
                as: 'leaf',
                tile: true,
            },
            floor,
            // The open workshop.
            { d: box(918, 176, 464, 88), color: '#f0dcb4' },
            { d: box(918, 176, 464, 88), as: 'near', opacity: 0.32 },
            { d: box(912, 170, 8, 112) + box(1380, 170, 8, 112) + box(912, 168, 476, 6), color: WOOD },
            { d: 'M880 172L944 118H1356L1420 172z', color: TILE },
            {
                d: [134, 148, 161].map((y, i) => box(926 - i * 17, y, 448 + i * 34, 1.8)).join(''),
                as: 'near',
                opacity: 0.3,
            },
            { d: hung.map(([, x]) => box(x - 0.6, 172, 1.2, 8)).join(''), as: 'near' },
            ...hung.map(([color, x]): Layer => ({ d: body, color, at: [x, 179, 1.04] })),
            { d: neck, as: 'near', at: [hung[0][1], 179, 1.04] },
            ...hung.slice(1).map(([, x]): Layer => ({ d: neck, as: 'near', at: [x, 179, 1.04] })),
            // Someone at the bench, with the next one.
            { d: box(1040, 280, 130, 6) + box(1050, 284, 6, 20) + box(1154, 284, 6, 20), color: WOOD },
            { d: 'M1078 280c0 -8 8 -11 15 -7c6 -6 24 -6 24 7z' + box(1115, 275, 40, 3.4), color: '#e0a458' },
            { d: person(1062, 300, 42) + people(296, [820, 836, 1220, 1290, 1306, 1450]), as: 'near' },
        ],
    };
}

/* ------------------------------ Terms: Plaza Sugbo, City Hall and Magellan's Cross -- */

function plaza(): Scene {
    let glass = '';
    for (const y of [168, 194, 222])
        for (let x = 790; x < 980; x += 22) if (x < 866 || x > 892) glass += box(x, y, 12, 15);
    const sides = [1058, 1204].map((x) => 'M' + x + ' 270v-60q19 -24 38 0v60z').join('');
    const middle = 'M1112 270v-64q38 -34 76 0v64z';
    return {
        name: "Plaza Sugbo and Magellan's Cross",
        ground: 'street',
        glows: [
            [1150, 284, 190, 80],
            [880, 210, 190, 90],
        ],
        layers: [
            farHills,
            ...houses,
            ...church.map((layer): Layer => ({ ...layer, at: [206, 0, 1] })),
            { d: box(774, 152, 222, 112) + box(850, 136, 70, 20), as: 'church' },
            {
                d:
                    box(768, 148, 234, 6) +
                    box(846, 132, 78, 5) +
                    [860, 878, 892, 910].map((x) => box(x - 2.5, 154, 5, 110)).join(''),
                color: WHITE,
            },
            { d: glass, as: 'near', opacity: 0.4 },
            { d: glass + box(872, 222, 26, 42), lit: 0 },
            { d: box(884, 96, 2.2, 38), as: 'near' },
            { d: 'M886 97q9 -4 17 0t11 0v13q-7 4 -13 0t-15 0z', color: GOLD },
            floor,
            // The eight-sided kiosk. The cross stands tall against a light wall, so it shows at any hour.
            { d: 'M1030 286h240l-12 -16h-216z', color: STONE },
            { d: box(1048, 178, 204, 93), color: CREAM },
            { d: sides, as: 'near', opacity: 0.6 },
            { d: middle, color: '#d8c397' },
            { d: sides + middle, lit: 0 },
            { d: box(1130, 258, 40, 13) + box(1136, 251, 28, 8), color: STONE },
            { d: box(1145, 190, 10, 62) + box(1125, 206, 50, 9), color: '#5a3419' },
            { d: 'M1026 182L1090 134H1210L1274 182z' + 'M1108 114L1150 80L1192 114z', color: TILE },
            { d: box(1120, 113, 60, 22), color: CREAM },
            {
                d:
                    box(1149, 62, 2.4, 20) +
                    box(1144, 68, 12.4, 2.4) +
                    [150, 166].map((y, i) => box(1069 - i * 21, y, 162 + i * 42, 1.6)).join(''),
                as: 'near',
                opacity: 0.6,
            },
            { d: people(300, [700, 716, 820, 940, 956, 1020, 1084, 1212, 1228, 1300, 1420]), as: 'near' },
        ],
    };
}

/* --------------------------------------------- Privacy: Casa Gorordo, windows shut -- */

function house(): Scene {
    const shutters = Array.from({ length: 6 }, (_, i) => 1006 + i * 49);
    let grid = '';
    for (const x of shutters) {
        for (let c = 1; c < 5; c++) grid += box(x + c * 8.6, 158, 1.1, 32);
        for (let r = 1; r < 4; r++) grid += box(x, 158 + r * 8, 43, 1.1);
    }
    const panes = shutters.map((x) => box(x, 158, 43, 32)).join('');
    const below = [1030, 1076, 1212, 1258].map((x) => box(x, 216, 18, 24)).join('');
    return {
        name: 'Casa Gorordo',
        ground: 'street',
        glows: [[1150, 180, 230, 80]],
        layers: [
            farHills,
            {
                d:
                    tree(60, 264, 1.5) +
                    tree(230, 264, 1.2) +
                    tree(420, 264, 1.6) +
                    tree(600, 264, 1.2) +
                    tree(760, 264, 1.5),
                as: 'leaf',
                tile: true,
            },
            { d: tree(946, 266, 2.7) + tree(1392, 266, 2.3), as: 'leaf' },
            floor,
            { d: box(1008, 200, 284, 66), color: STONE },
            { d: box(1002, 150, 298, 52), color: WOOD },
            { d: box(994, 198, 314, 5) + box(1000, 150, 302, 4), color: '#6d4426' },
            // Capiz panels, all closed.
            { d: panes, color: '#f7f0dc' },
            { d: panes, lit: 0 },
            { d: grid, color: '#6d4426' },
            { d: eaves(1151, 154, 182, 56), color: TILE },
            {
                d: [112, 124, 136].map((y, i) => box(1062 - i * 16, y, 178 + i * 32, 1.6)).join(''),
                as: 'near',
                opacity: 0.28,
            },
            { d: below + 'M1132 266v-38q19 -22 38 0v38z', as: 'near' },
            { d: below, lit: 2 },
            // The garden wall and its gate.
            {
                d:
                    box(-3200, 236, 4212, 34) +
                    box(1288, 236, 3512, 34) +
                    box(-3200, 232, 4212, 6) +
                    box(1288, 232, 3512, 6),
                color: CREAM,
            },
            { d: people(294, [700, 716, 860]), as: 'near' },
        ],
    };
}

/* -------------------------------------- Status: Mactan airport and its control tower -- */

function airport(): Scene {
    const hall = Array.from({ length: 6 }, (_, i) => 640 + i * 68);
    const plane =
        'M-46 1Q-48 -5 -38 -6H26Q42 -6 47 1Q43 7 28 7H-30Q-42 7 -46 1z' +
        'M-42 -4L-52 -25H-41L-25 -5z' +
        'M-40 -1L-54 -7H-46L-30 -2z';
    const wing = 'M-2 3L-20 19H-9L16 4z';
    const cabin = Array.from({ length: 9 }, (_, i) => box(-24 + i * 6.4, -3, 3, 3)).join('') + 'M34 -3h6l3 3h-9z';
    const parked = (x: number, tail: string): Layer[] => [
        { d: plane, color: WHITE, at: [x, 286, 1.25] },
        { d: 'M-42 -4L-52 -25H-41L-25 -5z', color: tail, at: [x, 286, 1.25] },
        { d: wing + cabin + dot(-10, 11, 3) + dot(30, 11, 2.6), as: 'near', at: [x, 286, 1.25] },
    ];
    return {
        name: 'Mactan airport',
        ground: 'street',
        glows: [
            [1150, 118, 80, 60],
            [840, 236, 260, 70],
        ],
        layers: [
            { d: places.cove.island, as: 'far' },
            { d: 'M-3200 262v-10H4800v10z', as: 'far' },
            floor,
            // The hall, with its wave of timber arches.
            { d: hall.map((x) => 'M' + x + ' 264v-34q34 -44 68 0v34z').join(''), color: '#d99a55' },
            { d: hall.map((x) => 'M' + (x + 5) + ' 264v-32q29 -36 58 0v32z').join(''), color: '#a9d0ee' },
            { d: hall.map((x) => 'M' + (x + 5) + ' 264v-32q29 -36 58 0v32z').join(''), lit: 0 },
            {
                d:
                    hall.flatMap((x) => [x + 19, x + 34, x + 49].map((m) => box(m - 0.7, 214, 1.4, 50))).join('') +
                    box(640, 240, 408, 1.6),
                as: 'near',
                opacity: 0.45,
            },
            // The tower.
            { d: 'M1134 266L1141 128H1159L1166 266z', color: CREAM },
            { d: 'M1150 128H1159L1166 266H1150z', as: 'near', opacity: 0.18 },
            {
                d: 'M1118 130h64l-5 8h-54z' + box(1124, 98, 52, 6) + box(1149, 68, 2, 31) + box(1140, 82, 20, 1.8),
                as: 'near',
            },
            { d: 'M1118 130L1126 104H1174L1182 130z', color: '#a9d0ee' },
            { d: 'M1118 130L1126 104H1174L1182 130z', lit: 0 },
            { d: [1134, 1150, 1166].map((x) => box(x - 0.8, 104, 1.6, 26)).join(''), as: 'near' },
            { d: dot(1150, 67, 3.2), color: RED },
            ...parked(1300, VIOLET),
            ...parked(1450, GOLD),
            // One just off the runway.
            {
                d: 'M-44 11Q-47 5 -37 2L24 -19Q40 -24 47 -19Q45 -12 31 -7L-26 13Q-39 16 -44 11z',
                color: WHITE,
                at: [930, 92, 0.95],
            },
            { d: 'M-42 6L-59 -10L-48 -14L-26 -2z', color: PINK, at: [930, 92, 0.95] },
            { d: 'M-2 -5L-14 15L-3 11L16 -11z', as: 'near', at: [930, 92, 0.95] },
            { d: Array.from({ length: 60 }, (_, i) => dot(-1380 + i * 74, 310, 1.8)).join(''), as: 'bulb' },
            { d: people(288, [1206, 1218]), as: 'near' },
        ],
    };
}

/* --------------------------------------------- Page not found: Osmeña Peak -- */

function peak(): Scene {
    const rnd = random(1013);
    const ridge = (base: number, low: number, high: number, step: number) => {
        let d = 'M-3200 1400V' + base;
        for (let x = -1500; x < 3100; ) {
            const w = step * (0.7 + rnd() * 0.7);
            const h = low + rnd() * (high - low);
            // Small, steep, pointed hills, like teeth.
            d +=
                'L' +
                n(x) +
                ' ' +
                base +
                'Q' +
                n(x + w * 0.36) +
                ' ' +
                n(base - h * 0.42) +
                ' ' +
                n(x + w * 0.47) +
                ' ' +
                n(base - h) +
                'q' +
                n(w * 0.03) +
                ' -3 ' +
                n(w * 0.06) +
                ' 0Q' +
                n(x + w * 0.66) +
                ' ' +
                n(base - h * 0.4) +
                ' ' +
                n(x + w) +
                ' ' +
                base;
            x += w * 0.82;
        }
        return d + 'H4800V1400z';
    };
    return {
        name: 'Osmeña Peak',
        ground: 'hill',
        glows: [[1022, 278, 46, 40]],
        layers: [
            { d: ridge(262, 50, 112, 150), as: 'haze' },
            { d: ridge(274, 44, 104, 170), as: 'far' },
            { d: ridge(296, 30, 78, 190), as: 'leaf' },
            {
                d: 'M-3200 1400V322C-400 316 300 312 760 306S1050 244 1150 160q5 -5 10 0C1240 262 1330 300 1600 308S3000 318 4800 322V1400z',
                as: 'near',
            },
            // At the top, a flag and someone taking in the view.
            { d: box(1163, 118, 2.2, 48) + person(1146, 169, 30), as: 'near' },
            { d: 'M1165 119q9 -4 17 0t12 0v14q-7 4 -13 0t-16 0z', color: GOLD },
            // Someone else on the trail, by the sign.
            { d: person(1010, 292, 32), as: 'near' },
            { d: dot(1022, 278, 2.6), as: 'bulb' },
            { d: box(1046, 246, 4, 44), color: WOOD },
            { d: 'M1030 250h30l8 6l-8 6h-30z' + 'M1066 266h-28l-8 5.5l8 5.5h28z', color: '#e3bd84' },
            { d: 'M700 340C860 330 960 306 1010 294S1080 250 1120 214', color: STONE, line: 3, opacity: 0.55 },
        ],
    };
}

/* ------------------------------------------------- Your first event: a jeepney stop -- */

function stop(): Scene {
    return {
        name: 'A jeepney stop',
        ground: 'street',
        glows: [
            [960, 236, 120, 90],
            [1066, 280, 70, 40],
        ],
        layers: [
            ...houses,
            floor,
            { d: tree(850, 268, 1.7) + tree(1370, 268, 1.5) + tree(1440, 268, 1.8), as: 'leaf' },
            // The shed, with a bench and people waiting.
            {
                d:
                    box(896, 204, 5, 74) +
                    box(1019, 204, 5, 74) +
                    box(904, 254, 74, 4) +
                    box(912, 258, 3, 20) +
                    box(966, 258, 3, 20),
                as: 'near',
            },
            { d: 'M880 206L892 188H1028L1040 206z', color: VIOLET },
            { d: box(880, 205, 160, 4), color: GOLD },
            { d: people(278, [930, 948, 990, 1006]), as: 'near' },
            // The sign by the road.
            { d: box(1050, 206, 3, 84), as: 'near' },
            { d: 'M1040 190h23q4 0 4 4v18q0 4 -4 4h-23q-4 0 -4 -4v-18q0 -4 4 -4z', color: AQUA },
            { d: 'M1041 207v-9h16l3 5v4z' + dot(1046, 208, 2.4) + dot(1056, 208, 2.4), color: WHITE },
            ...jeepney(1086, 304),
        ],
    };
}

export const landmarks = { fort, colon, guitars, plaza, house, airport, peak, stop };
const drawn: Partial<Record<keyof typeof landmarks, Scene>> = {};

/** Drawn when first asked for. */
export const landmark = (name: keyof typeof landmarks): Scene => (drawn[name] ??= landmarks[name]());
