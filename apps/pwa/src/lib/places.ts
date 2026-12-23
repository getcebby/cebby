/**
 * Path data for the places in SkyPlace.astro, one per main page. Same box as
 * lib/skyline.ts: 1600 wide, centred on the page, with the horizon at y = 260.
 * What is below 260 is the ground or the sea in front of the viewer. The
 * landmark stands near x = 1150: right of the title on a wide screen, and still
 * in view on a phone, which shows about 270 to 1330.
 */
import { random } from './skyline';

export const n = (v: number) => +v.toFixed(1);
export const dot = (x: number, y: number, r: number) =>
    `M${n(x - r)} ${n(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
export const box = (x: number, y: number, w: number, h: number) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;

/** Someone standing with their feet at y. */
export const person = (x: number, y: number, tall = 27) => {
    const w = tall * 0.17;
    return (
        dot(x, y - tall * 0.87, n(tall * 0.13)) +
        `M${n(x - w)} ${y}v${n(-tall * 0.52)}q0 ${n(-tall * 0.2)} ${n(w)} ${n(-tall * 0.2)}t${n(w)} ${n(tall * 0.2)}V${y}z`
    );
};
export const people = (y: number, xs: number[]) => xs.map((x, i) => person(x, y, 25 + ((i * 7) % 5))).join('');

/** A coconut palm: a leaning trunk and seven drooping fronds. */
export const palm = (x: number, y: number, tall: number, lean = 8) => {
    const top = y - tall;
    const cx = x + lean;
    const f = tall * 0.42;
    let d = `M${n(x - 2.4)} ${y}Q${n(x - 1)} ${n(y - tall * 0.5)} ${n(cx - 1.2)} ${n(top)}h2.4Q${n(x + 3)} ${n(y - tall * 0.5)} ${n(x + 2.4)} ${y}z`;
    for (const [dx, dy, up] of [
        [-1, 0.34, 0.34],
        [1, 0.34, 0.34],
        [-0.86, -0.12, 0.4],
        [0.86, -0.12, 0.4],
        [-0.55, 0.66, 0.12],
        [0.55, 0.66, 0.12],
        [0.12, -0.5, 0.3],
    ]) {
        const ex = cx + dx * f;
        const ey = top + dy * f;
        d += `M${n(cx)} ${n(top)}Q${n(cx + dx * f * 0.5)} ${n(top - up * f - 2)} ${n(ex)} ${n(ey)}Q${n(cx + dx * f * 0.45)} ${n(top - up * f * 0.2 + 3)} ${n(cx)} ${n(top + 2)}z`;
    }
    return d;
};

/** A wide rain tree. */
export const tree = (x: number, y: number, s: number) =>
    box(x - 2 * s, y - 24 * s, 4 * s, 24 * s) +
    dot(x - 13 * s, y - 28 * s, n(11 * s)) +
    dot(x + 13 * s, y - 28 * s, n(11 * s)) +
    dot(x, y - 36 * s, n(15 * s));

/* ------------------------------------- Events: IT Park, and its night market -- */

function buildItPark() {
    const rnd = random(77);
    let towers = '';
    let edges = '';
    const windows = ['', '', '', ''];
    let x = -10;
    while (x < 1600) {
        const w = 62 + Math.round(rnd() * 46);
        const near = Math.exp(-(((x + w / 2 - 1130) / 210) ** 2));
        const h = Math.round(74 + rnd() * 52 + near * (62 + rnd() * 44));
        const top = 260 - h;
        const cut = rnd();
        // Flat, stepped or slanted roofs, as on the towers around the park.
        if (cut > 0.66) towers += `M${x} 262V${top + 16}L${x + w} ${top}V262z`;
        else if (cut > 0.36) towers += `M${x} 262V${top}h${n(w * 0.62)}v14h${n(w * 0.38)}V262z`;
        else towers += box(x, top, w, h + 2) + box(x + w * 0.3, top - 9, w * 0.34, 10);
        edges += box(x + w - 2, top + 18, 2, h - 18);
        for (let wy = top + 24; wy < 236; wy += 11) {
            for (let wx = x + 7; wx < x + w - 11; wx += 10) {
                if (rnd() < 0.42) windows[Math.floor(rnd() * 4)] += box(wx, wy, 6, 5.4);
            }
        }
        x += w + 5 + Math.round(rnd() * 16);
    }
    let trees = '';
    for (const [tx, s] of [
        [60, 1.1],
        [170, 0.9],
        [330, 1.15],
        [470, 0.95],
        [700, 1.1],
        [1420, 1.15],
        [1540, 0.9],
    ])
        trees += tree(tx, 264, s);
    // Market tents, with bulbs strung over them.
    const tents: { d: string; tint: number }[] = [];
    let posts = '';
    let bulbs = '';
    for (let i = 0; i < 7; i++) {
        const tx = 800 + i * 76;
        tents.push({ d: `M${tx} 243l31 -19l31 19l-3 6h-56z`, tint: i % 3 });
        posts += box(tx + 4, 246, 2.2, 26) + box(tx + 56, 246, 2.2, 26) + box(tx + 4, 260, 54, 11);
    }
    for (let i = 0; i < 4; i++) {
        const from = 770 + i * 152;
        posts += box(from, 196, 2.4, 78);
        if (i === 3) posts += box(from + 152, 196, 2.4, 78);
        for (let t = 0; t <= 1; t += 1 / 12) bulbs += dot(from + 1 + t * 152, 198 + 60 * t * (1 - t), 1.9);
    }
    const lamps = [250, 560, 1480].map((lx) => ({ x: lx, d: box(lx - 1.2, 206, 2.4, 74) + box(lx - 7, 203, 14, 3.6) }));
    const crowd =
        people(288, [612, 634, 742, 758, 838, 851, 902, 979, 993, 1006, 1078, 1140, 1153, 1214, 1290, 1304, 1391]) +
        people(300, [688, 868, 884, 1052, 1100, 1246, 1262]);
    return { towers, edges, windows, trees, tents, posts, bulbs, lamps, crowd };
}

/* ------------------------------------- Calendar: the city from the Busay hills -- */

function buildHills() {
    const rnd = random(4096);
    const lights = ['', '', '', ''];
    let blocks = '';
    for (let i = 0; i < 900; i++) {
        const x = -1500 + rnd() * 4600;
        const depth = rnd() ** 1.5;
        const y = 266 + depth * 84;
        // Denser downtown, and bigger the closer they are.
        if (rnd() > 0.35 + 0.65 * Math.exp(-(((x - 780) / 620) ** 2))) continue;
        const s = 1.7 + depth * 2;
        lights[i % 4] += box(x, y, s, s);
        if (i % 3 === 0) blocks += box(x - 4, y - 3 - depth * 5, 7 + depth * 9, 5 + depth * 6);
    }
    // The ridge the viewer stands on, low on the left and high on the right.
    const ridge =
        'M-3200 1400V352C-800 350 -200 346 200 342S640 330 780 312S940 262 1010 240S1100 216 1150 214H1330C1420 214 1500 196 1620 190S2300 176 4800 170V1400z';
    let grass = '';
    for (let x = 700; x < 1620; x += 7) {
        const t = Math.min(1, Math.max(0, (x - 780) / 300));
        const y = 314 - 98 * t * t * (3 - 2 * t);
        if (x > 1120 && x < 1345) continue;
        grass += `M${x} ${n(y + 4)}l${n(rnd() * 6 - 1)} ${n(-8 - rnd() * 7)}l2.4 ${n(9)}z`;
    }
    // The viewing deck: a rail, a roof on posts, and two people looking out.
    let deck = box(1118, 212, 226, 5) + box(1118, 192, 226, 2.4);
    for (let x = 1118; x <= 1342; x += 16) deck += box(x, 192, 2, 21);
    deck += box(1236, 158, 3, 56) + box(1326, 158, 3, 56) + 'M1218 160l64 -25l64 25z';
    const trees = palm(1408, 212, 84, -10) + palm(1462, 208, 64, 9) + palm(1010, 244, 46, -6) + palm(1575, 196, 92, -8);
    return { lights, blocks, ridge: ridge + grass, deck: deck + trees + people(213, [1158, 1171]) };
}

/* ------------------------------------------- Search: the lighthouse in Liloan -- */

const LAMP = { x: 1150, y: 103 };

const lighthouse = {
    lamp: LAMP,
    islands: 'M-3200 262v-6H-500C-300 254 -160 244 40 243S300 250 420 251S560 246 640 247S780 256 860 262z',
    headland:
        'M842 268C880 262 900 250 940 244S1010 216 1070 209S1230 204 1300 208S1500 190 1640 186S2600 178 4800 176V440H1500C1360 420 1240 330 1080 300S900 282 842 268z',
    rocks: dot(872, 268, 9) + dot(900, 274, 12) + dot(850, 273, 6) + dot(936, 284, 10),
    trees:
        palm(1330, 210, 74, 10) +
        palm(1392, 206, 92, -9) +
        palm(1268, 210, 50, -6) +
        palm(1520, 194, 80, 8) +
        tree(1450, 206, 1),
    tower: `M1133 210L1139 122h22L1167 210z`,
    shade: `M1152 122h9L1167 210h-13z`,
    gallery:
        box(1134, 117, 32, 5) +
        box(1136, 108, 1.4, 10) +
        box(1163, 108, 1.4, 10) +
        'M1140 96h20l-3 -7q-7 -7 -14 0z' +
        box(1149.2, 78, 1.6, 8),
    glass: box(1142, 96, 16, 21),
    house: 'M1184 210v-22h44v22zM1179 189l27 -16l27 16z',
    windows: box(1148, 138, 4, 6) + box(1148, 160, 4, 6) + box(1192, 194, 7, 7) + box(1212, 194, 7, 7),
};

/* ------------------------------------------------ Saved: bangkas moored off Mactan -- */

function buildCove() {
    let pier = box(1130, 268, 3700, 6);
    for (let x = 1140; x < 3000; x += 44) pier += box(x, 270, 4, 34);
    // A nipa hut at the end, with a lamp.
    pier += box(1246, 232, 3, 38) + box(1318, 232, 3, 38) + box(1250, 252, 68, 3) + 'M1228 236l54 -34l54 34z';
    pier += box(1150, 214, 2.4, 56) + box(1144, 211, 14, 3.4);
    return {
        pier,
        island:
            'M-3200 262v-9H-300C-120 250 60 240 260 241S560 252 700 262zM980 262C1100 252 1300 246 1500 245S2600 240 4800 240V262z' +
            palm(180, 243, 26, 4) +
            palm(214, 243, 32, -5) +
            palm(252, 242, 24, 5) +
            palm(330, 243, 30, 4) +
            palm(396, 246, 24, -4),
        // Where each boat lies, closest to the pier first.
        berths: [
            { x: 960, y: 292, s: 1.12 },
            { x: 770, y: 278, s: 0.86 },
            { x: 560, y: 298, s: 1.18 },
            { x: 420, y: 274, s: 0.76 },
            { x: 900, y: 266, s: 0.58 },
            { x: 660, y: 266, s: 0.56 },
            { x: 330, y: 312, s: 1.3 },
            { x: 790, y: 330, s: 1.42 },
        ],
        boat: {
            // Bow and stern turn up; the outrigger (katig) floats alongside.
            hull: 'M-66 -13Q-50 5 -30 6H34Q54 4 70 -16Q50 -5 34 -5H-34Q-52 -5 -66 -13z',
            stripe: 'M-47 -2.6Q-40 0 -32 0H36Q46 -1 54 -5.6Q44 -2.6 34 -2.6H-34Q-41 -2.4 -47 -2.6z',
            rig: 'M-52 12H56M-26 -4L-30 12M28 -4L32 12M-20 -5V-25M22 -5V-25M4 -25V-46',
            roof: 'M-27 -25Q1 -31 29 -25V-22H-27z',
        },
    };
}

/* ------------------------------------- Communities: a street dressed for fiesta -- */

function buildStreet() {
    const rnd = random(1565);
    let houses = '';
    let roofs = '';
    const windows = ['', '', '', ''];
    let x = 0;
    while (x < 1600) {
        const width = 84 + Math.round(rnd() * 44);
        // The last house ends at the edge, where the mirrored copy begins.
        const w = 1600 - x - width < 84 ? 1600 - x : width;
        const h = 50 + Math.round(rnd() * 22);
        const top = 262 - h;
        houses += box(x, top, w, h + 2);
        roofs += `M${x - 7} ${top + 1}L${n(x + w * 0.2)} ${top - 21}H${n(x + w * 0.8)}L${x + w + 7} ${top + 1}z`;
        // Wide capiz windows upstairs, a door and a shop front below.
        const panes = Math.max(2, Math.floor((w - 14) / 24));
        const gap = (w - panes * 17) / (panes + 1);
        for (let i = 0; i < panes; i++) {
            const wx = x + gap + i * (17 + gap);
            const set = Math.floor(rnd() * 4);
            for (let c = 0; c < 3; c++)
                for (let r = 0; r < 2; r++) windows[set] += box(wx + c * 5.9, top + 9 + r * 7, 4.7, 5.8);
        }
        windows[Math.floor(rnd() * 4)] += box(x + w * 0.24, 240, 11, 22);
        x += w;
    }
    const church =
        'M1086 264V170l12 -6v-10h9v7l31 -25l31 25v-7h9v10l12 6v94z' +
        'M1196 264V112h42v152zM1192 113h50v-5h-50zM1198 108q19 -34 38 0zM1215.6 90V70h-5v-3h5v-6h2.8v6h5v3h-5v20z';
    const churchGlass =
        dot(1138, 176, 8) + 'M1130 264v-28q8 -13 16 0v28zM1210 146v-15q7 -11 14 0v15zM1210 186v-15q7 -11 14 0v15z';
    // Banderitas: two runs of string, with a flag every 22 units.
    let string = '';
    const flags = ['', '', '', '', ''];
    let k = 0;
    for (const [start, y, span, sag] of [
        [-1500, 118, 300, 26],
        [-1380, 142, 260, 20],
    ]) {
        for (let from = start; from < 3200; from += span) {
            string += `M${from} ${y}Q${from + span / 2} ${y + sag * 2} ${from + span} ${y}`;
            const count = Math.round(span / 22);
            for (let i = 0; i < count; i++) {
                const t = (i + 0.5) / count;
                const fx = from + t * span;
                const fy = y + 4 * sag * t * (1 - t);
                const tilt = (1 - 2 * t) * 5;
                flags[k++ % 5] +=
                    `M${n(fx - 7)} ${n(fy - tilt * 0.6)}L${n(fx + 7)} ${n(fy + tilt * 0.6)}L${n(fx - tilt * 0.5)} ${n(fy + 19)}z`;
            }
        }
    }
    const crowd =
        people(286, [420, 434, 560, 640, 655, 668, 782, 858, 871, 948, 1030, 1043, 1058, 1160, 1276, 1290, 1380]) +
        people(300, [500, 516, 720, 905, 1100, 1114, 1220]);
    return { houses, roofs, windows, church, churchGlass, string, flags, crowd };
}

export const places = {
    itpark: buildItPark(),
    hills: buildHills(),
    lighthouse,
    cove: buildCove(),
    street: buildStreet(),
};
/** 'month' has a scene for each month (lib/months.ts), and the smaller pages have landmarks (lib/landmarks.ts). */
export type Place =
    | 'bridge'
    | 'itpark'
    | 'lighthouse'
    | 'cove'
    | 'street'
    | 'month'
    | keyof typeof import('./landmarks').landmarks;
