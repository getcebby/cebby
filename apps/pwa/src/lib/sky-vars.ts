import { css, type Rgb, type sceneAt } from './sky';

type Scene = ReturnType<typeof sceneAt>;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** The scene as CSS variables, for SkyScene.astro's style and for the browser. */
export function sceneVarMap(scene: Scene): Record<string, string> {
    const { sky, land, water, sun, moon, night, altitude } = scene;
    // Low sun is orange, high sun is close to white.
    const high = clamp01(altitude / 28);
    const warm = (from: Rgb, to: Rgb) => css(from.map((c, i) => c + (to[i] - c) * high) as Rgb);
    // Turn the lit side of the Moon toward the Sun.
    const toSun = (Math.atan2(sun.y - moon.y, sun.x - moon.x) * 180) / Math.PI;
    const up = clamp01((78 - moon.y) / 8);
    return {
        '--sky-0': css(sky[0]),
        '--sky-1': css(sky[1]),
        '--sky-2': css(sky[2]),
        '--sky-3': css(sky[3]),
        '--land-far': css(land[0]),
        '--land-mid': css(land[1]),
        '--land-near': css(land[2]),
        '--water-0': css(water[0]),
        '--water-1': css(water[1]),
        // Two decimals: finer steps can't be seen, and each one restyles the whole scene.
        '--night': night.toFixed(2),
        '--stars': clamp01((-altitude - 5) / 9).toFixed(3),
        '--sun-x': sun.x.toFixed(2),
        '--sun-y': Math.min(130, sun.y).toFixed(2),
        '--sun-disc': warm([255, 214, 150], [255, 253, 240]),
        '--sun-glow': warm([255, 150, 84], [255, 244, 214]),
        '--sun-glow-strength': (altitude < -8 ? 0 : 0.72 - high * 0.34).toFixed(3),
        '--sun-glint': clamp01(1 - Math.abs(altitude - 3) / 24).toFixed(3),
        '--moon-x': moon.x.toFixed(2),
        '--moon-y': Math.min(130, moon.y).toFixed(2),
        '--moon-tilt': `${(moon.phase < 0.5 ? toSun : toSun + 180).toFixed(1)}deg`,
        '--moon-light': (0.3 + night * 0.7).toFixed(3),
        '--moon-glint': (up * night * 0.7).toFixed(3),
    };
}

export const sceneVars = (scene: Scene) =>
    Object.entries(sceneVarMap(scene))
        .map(([k, v]) => `${k}:${v}`)
        .join(';');

/**
 * What moves in every frame, and the only elements that read it. The browser
 * sets these there: on the scene itself they would restyle everything in it.
 */
export const MOVING: Record<string, string> = {
    '--stars': '.sky-stars',
    '--sun-x': '.sky-sun-glow, .sky-sun, .sky-glint-sun',
    '--sun-y': '.sky-sun-glow, .sky-sun',
    '--sun-glow-strength': '.sky-sun-glow',
    '--sun-glint': '.sky-glint-sun',
    '--moon-x': '.sky-moon, .sky-glint-moon',
    '--moon-y': '.sky-moon',
    '--moon-tilt': '.sky-moon',
    '--moon-light': '.sky-moon',
    '--moon-glint': '.sky-glint-moon',
    // Set by the homepage's journey.
    '--clear': '.sky-stars',
    '--drift': '.sky-hills, .sky-city, .sky-bridge',
};
