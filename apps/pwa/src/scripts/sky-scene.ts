/**
 * Keeps SkyScene.astro current in the browser: draws the stars, and moves a
 * "now" scene along with the clock (cached pages can be hours old).
 */
import { dayNumber, hourOfDay, moonPath, project, sceneAt, chase } from '../lib/sky';
import { MOVING, sceneVarMap } from '../lib/sky-vars';
import { BRIGHT_STARS } from '../lib/stars';

// Faint background stars, the same ones on every visit.
const FAINT: [number, number, number][] = (() => {
    let seed = 565;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: 190 }, () => [rnd() * 360, Math.asin(rnd() * 1.8 - 1) * 57.3 || 0, 3.4 + rnd() * 1.4]);
})();
const STARS = [...BRIGHT_STARS, ...FAINT].filter(([, dec]) => Number.isFinite(dec));

export interface SkyScene {
    el: HTMLElement;
    /** `hours` is the time of day to light the scene for; defaults to the moment's own. */
    draw(moment: number, hours?: number): void;
    /** Sets a CSS variable where it is read, and only when it has changed. */
    set(name: string, value: string): void;
}

const scenes = new WeakMap<HTMLElement, SkyScene>();

export function mountSky(el: HTMLElement): SkyScene {
    const known = scenes.get(el);
    if (known) return known;

    const canvas = el.querySelector<HTMLCanvasElement>('.sky-stars')!;
    const ctx = canvas.getContext('2d');
    const moonEl = el.querySelector<SVGPathElement>('[data-moon]');
    const themeColor = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
    let width = 0;
    let height = 0;
    let phase = -1;
    let skyTop = '';
    let last: [number, number?] | null = null;

    const readers = new Map(
        Object.entries(MOVING).map(([name, selector]) => [name, [...el.querySelectorAll<HTMLElement>(selector)]]),
    );
    const values = new Map<string, string>();
    const set = (name: string, value: string) => {
        if (values.get(name) === value) return false;
        values.set(name, value);
        for (const reader of readers.get(name) ?? [el]) reader.style.setProperty(name, value);
        return true;
    };

    const drawStars = (sidereal: number) => {
        if (!ctx || !width) return;
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = '#fff';
        for (const [ra, dec, mag] of STARS) {
            const p = project(sidereal - ra, dec);
            if (p.y < 0.02 || p.north > 0.45) continue;
            const r = Math.max(0.45, 1.75 - mag * 0.32);
            // Dimmer near the horizon, as in real air.
            ctx.globalAlpha = Math.min(1, p.y * 3.5) * Math.min(1, Math.max(0.2, 1.1 - mag * 0.23));
            ctx.beginPath();
            // The canvas ends at the horizon, which is 78% of the scene.
            ctx.arc(((50 + p.x * 50) / 100) * width, ((78 - p.y * 82) / 78) * height, r, 0, 7);
            ctx.fill();
        }
    };

    const scene: SkyScene = {
        el,
        set,
        draw(moment, hours) {
            last = [moment, hours];
            const state = sceneAt(moment, hours);
            const vars = sceneVarMap(state);
            for (const key in vars) set(key, vars[key]);
            if (Math.abs(state.moon.phase - phase) > 0.004) {
                phase = state.moon.phase;
                moonEl?.setAttribute('d', moonPath(phase, 26));
            }
            if (vars['--stars'] !== '0.000') drawStars(state.sidereal);
            // The browser's own bar takes the colour of the top of the sky: Android
            // reads the meta tag, and iOS the page's background (Layout.astro).
            const top = vars['--sky-0'];
            if (top === skyTop) return;
            skyTop = top;
            themeColor.forEach((m) => (m.content = top));
            // Not inherited (Layout.astro), so the rest of the page isn't restyled.
            document.documentElement.style.setProperty('--sky-top', top);
            document.body.style.setProperty('--sky-top', top);
        },
    };

    new ResizeObserver(() => {
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        canvas.width = width * ratio;
        canvas.height = height * ratio;
        ctx?.scale(ratio, ratio);
        if (last) scene.draw(...last);
    }).observe(canvas);

    scenes.set(el, scene);
    return scene;
}

document.querySelectorAll<HTMLElement>('[data-sky]').forEach((el) => {
    // The homepage drives its own scene (scripts/sky-journey.ts).
    if (el.closest('[data-sky-journey]')) return;
    const scene = mountSky(el);
    const shown = Number(el.dataset.skyMoment);
    scene.draw(shown);
    if (el.dataset.sky !== 'now') return;

    // Turn from the time the page was rendered to the time it is.
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const catchUp = () => {
        const now = Date.now();
        const target = hourOfDay(now) + (dayNumber(now) - dayNumber(shown)) * 24;
        let hours = hourOfDay(shown);
        if (still || Math.abs(now - shown) < 5 * 60_000) return scene.draw(now);
        let before = performance.now();
        requestAnimationFrame(function frame(t) {
            hours = chase(hours, target, Math.min(0.05, (t - before) / 1000));
            before = t;
            scene.draw(now, hours);
            if (hours !== target) requestAnimationFrame(frame);
        });
    };
    catchUp();
    setInterval(() => document.hidden || scene.draw(Date.now()), 60_000);
});
