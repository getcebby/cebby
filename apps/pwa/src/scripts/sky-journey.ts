/**
 * The homepage journey: scroll position becomes a moment in time.
 *
 * Each [data-moment] stop is a point in time. Between two stops the sky turns
 * from one to the other. The loop runs only until the sky has caught up with
 * the scroll, then stops, so a page at rest does no work.
 */
import { chase, foldHours } from '../lib/sky';
import { mountSky } from './sky-scene';

const root = document.querySelector<HTMLElement>('[data-sky-journey]');
if (root) start(root);

function start(root: HTMLElement) {
    const scene = mountSky(root.querySelector<HTMLElement>('[data-sky]')!);
    const stops = [...root.querySelectorAll<HTMLElement>('[data-moment]')];
    const clockTime = root.querySelector<HTMLElement>('[data-clock-time]')!;
    const clockDate = root.querySelector<HTMLElement>('[data-clock-date]')!;
    const marks = [...root.querySelectorAll<HTMLElement>('[data-mark]')];
    const still = matchMedia('(prefers-reduced-motion: reduce)');

    const timeFormat = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila',
        hour: 'numeric',
        minute: '2-digit',
    });
    const dateFormat = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    });
    const HOUR = 3_600_000;

    let moments: number[] = [];
    let hours: number[] = [];
    let centers: number[] = [];

    // Stops marked "now" follow the clock; cached HTML can be hours old.
    const readMoments = () => {
        const now = Date.now();
        moments = stops.map((el) => (el.dataset.moment === 'now' ? now : Number(el.dataset.moment)));
        // An event that began since the page was cached is happening, not past.
        for (let i = 1; i < moments.length; i++) moments[i] = Math.max(moments[i], moments[i - 1]);
        hours = foldHours(moments);
    };
    const measure = () => {
        centers = stops.map((el) => {
            const box = el.getBoundingClientRect();
            return box.top + window.scrollY + box.height / 2;
        });
    };

    const shown = { hours: 0, moment: Number(scene.el.dataset.skyMoment), stop: -1 };

    const target = () => {
        const c = window.scrollY + window.innerHeight / 2;
        let i = 0;
        while (i < centers.length - 1 && c >= centers[i + 1]) i++;
        const next = Math.min(i + 1, centers.length - 1);
        const span = centers[next] - centers[i];
        const raw = span > 0 ? Math.min(1, Math.max(0, (c - centers[i]) / span)) : 0;
        // Hold still while a stop is being read; travel in the space between.
        const t = Math.min(1, Math.max(0, (raw - 0.3) / 0.4));
        const eased = still.matches ? Math.round(raw) : t * t * (3 - 2 * t);
        return {
            stop: raw < 0.5 ? i : next,
            hours: hours[i] + (hours[next] - hours[i]) * eased,
            moment: moments[i] + (moments[next] - moments[i]) * eased,
            drift: centers.length > 1 ? (i + raw) / (centers.length - 1) : 0,
            // Stars dim behind text and come out in the space between stops.
            clear: 0.4 + 0.6 * Math.min(1, Math.min(raw, 1 - raw) * 3),
        };
    };

    let before = 0;
    let running = false;

    const frame = (time: number) => {
        const seconds = Math.min(0.05, (time - before) / 1000);
        before = time;
        const to = target();
        if (still.matches) {
            shown.hours = to.hours;
            shown.moment = to.moment;
        } else {
            shown.hours = chase(shown.hours, to.hours, seconds);
            shown.moment += (to.moment - shown.moment) * (1 - Math.exp(-7 * seconds));
            if (Math.abs(to.moment - shown.moment) < 60_000 && shown.hours === to.hours) shown.moment = to.moment;
        }
        const arrived = shown.hours === to.hours && shown.moment === to.moment;

        if (!still.matches) scene.el.style.setProperty('--drift', to.drift.toFixed(3));
        scene.el.style.setProperty('--clear', to.clear.toFixed(3));
        // The Moon and stars use the real date; the Sun uses the folded hours.
        scene.draw(shown.moment, ((shown.hours % 24) + 24) % 24);

        // In flight the minutes are a blur, so round them to a readable tick.
        const midnight = Math.floor((shown.moment + 8 * HOUR) / (24 * HOUR)) * 24 * HOUR - 8 * HOUR;
        const tick = arrived
            ? shown.moment
            : midnight + Math.round(((((shown.hours % 24) + 24) % 24) * 60) / 5) * 5 * 60_000;
        clockTime.textContent = timeFormat.format(tick);
        clockDate.textContent = dateFormat.format(shown.moment);

        if (to.stop !== shown.stop) {
            shown.stop = to.stop;
            const id = stops[to.stop].dataset.day;
            marks.forEach((m) => m.toggleAttribute('data-active', m.dataset.mark === id));
            marks[0]?.parentElement?.toggleAttribute('data-past', !id);
        }
        running = !arrived;
        if (running) requestAnimationFrame(frame);
    };
    const wake = () => {
        if (running) return;
        running = true;
        before = performance.now();
        requestAnimationFrame(frame);
    };

    readMoments();
    measure();
    // Begin from the sky the server drew and turn to the current one.
    shown.hours = foldHours([shown.moment])[0];
    wake();

    window.addEventListener('scroll', wake, { passive: true });
    new ResizeObserver(() => (measure(), wake())).observe(root);
    window.addEventListener('pageshow', () => (readMoments(), measure(), wake()));
    setInterval(() => document.hidden || (readMoments(), wake()), 30_000);

    // Date marks jump straight to their event. The page moves at once and the
    // sky follows, rather than every event in between scrolling past.
    marks.forEach((mark) =>
        mark.addEventListener('click', (e) => {
            const to = document.getElementById(mark.getAttribute('href')!.slice(1));
            if (!to) return;
            e.preventDefault();
            to.scrollIntoView({ behavior: 'instant', block: 'center' });
            history.replaceState(null, '', mark.getAttribute('href'));
            to.querySelector<HTMLElement>('a')?.focus({ preventScroll: true });
            if (!still.matches) {
                to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
            }
        }),
    );
}
