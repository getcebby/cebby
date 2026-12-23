/**
 * Path data for the skyline in SkyScene.astro: the Busay hills, the city and
 * the CCLEX bridge. Built once per server process from a fixed seed, so every
 * page and every visit draws the same city.
 *
 * Coordinates are a 1600 x 260 box with the waterline at y = 260. A phone
 * shows roughly the middle 460 units, so both bridge towers sit inside that.
 */

const BASE = 260;

export function random(seed: number) {
    return () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };
}

function buildCity() {
    const rnd = random(1521);
    let towers = '';
    // Four sets of windows, switched on one after another as it gets dark.
    const windows = ['', '', '', ''];
    let x = -20;
    while (x < 1620) {
        const w = 16 + Math.round(rnd() * 22);
        // Two clusters (IT Park and the business park) stand above the rest.
        const cluster = Math.exp(-(((x - 640) / 150) ** 2)) + Math.exp(-(((x - 1090) / 190) ** 2)) * 0.85;
        const h = Math.round(24 + rnd() * 34 + cluster * (30 + rnd() * 62));
        const top = BASE - h;
        towers += `M${x} ${BASE}V${top}`;
        const roof = rnd();
        if (h > 70 && roof > 0.72) towers += `h${w / 2 - 1}v-14h2v14h${w / 2 - 1}`;
        else if (h > 60 && roof > 0.45) towers += `h4v-7h${w - 8}v7h4`;
        else if (roof < 0.12) towers += `l${w} -9`;
        else towers += `h${w}`;
        towers += `V${BASE}z`;
        for (let wy = top + 6; wy < BASE - 10; wy += 8) {
            for (let wx = x + 4; wx < x + w - 4; wx += 6) {
                if (rnd() < 0.27) windows[Math.floor(rnd() * 4)] += `M${wx} ${wy}h2.4v3.4h-2.4z`;
            }
        }
        x += w + (rnd() < 0.3 ? Math.round(rnd() * 8) : 0);
    }
    return { towers, windows };
}

function buildBridge() {
    const deck = BASE - 56;
    const towers = [600, 1000];
    let cables = '';
    let solid = '';
    let lamps = '';
    // Deck, rising slightly toward the main span and running off both sides.
    solid += `M-3200 ${deck + 22}H-20Q400 ${deck + 4} 600 ${deck}H1000Q1200 ${deck + 4} 1620 ${deck + 22}H4800v5H1620Q1200 ${deck + 9} 1000 ${deck + 5}H600Q400 ${deck + 9} -20 ${deck + 27}H-3200z`;
    for (const t of towers) {
        // Legs lean in to one mast, topped by a cross.
        solid += `M${t - 13} ${BASE}L${t - 9} ${deck}L${t - 3} ${deck - 48}V${deck - 104}h-7v-4h7v-11h6v11h7v4h-7v56L${t + 9} ${deck}L${t + 13} ${BASE}h-7L${t + 4} ${deck + 8}h-8L${t - 6} ${BASE}z`;
        for (let i = 1; i <= 13; i++) {
            const reach = i * 14.6;
            const up = deck - 40 - i * 4.4;
            cables += `M${t} ${up.toFixed(1)}L${(t - reach).toFixed(1)} ${deck}M${t} ${up.toFixed(1)}L${(t + reach).toFixed(1)} ${deck}`;
        }
    }
    for (let x = 10; x < 1600; x += 58) {
        if (x > 420 && x < 1180) continue;
        const y = deck + 6 + (Math.abs(x - 800) - 200) * 0.034;
        solid += `M${x} ${y.toFixed(1)}h5V${BASE}h-5z`;
    }
    for (let x = 4; x < 1600; x += 22) {
        const out = Math.max(0, Math.abs(x - 800) - 200);
        lamps += `M${x} ${(deck - 3 + (out * out) / 27000).toFixed(1)}h2.2v2.2h-2.2z`;
    }
    return { solid, cables, lamps };
}

const HILLS =
    'M-20 260V176C60 150 120 138 190 146S300 96 372 92S470 132 540 128S640 84 716 78S820 108 884 112S1000 70 1076 66S1190 110 1262 116S1400 82 1470 88S1580 128 1620 132V260Z' +
    // Transmitter masts on the ridge above Busay.
    'M371 92l1.6 -34h1.6l1.6 34zM1070 67l1.8 -40h1.6l1.8 40zM1090 68l1.4 -24h1.4l1.4 24z';

export const skyline = { hills: HILLS, city: buildCity(), bridge: buildBridge() };
