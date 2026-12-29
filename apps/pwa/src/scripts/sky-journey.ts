/**
 * The homepage journey: scroll position becomes a moment in time.
 *
 * Each [data-moment] stop is a point in time. Between two stops the sky turns
 * from one to the other, and so does what stands in front of it: the bridge at
 * both ends, and each event's month in between (lib/months.ts). The loop runs only until the sky has caught up with
 * the scroll, then stops, so a page at rest does no work.
 */
import { HERO_EVENTS, heroCopy } from '../lib/journey';
import { chase, dayNumber, foldHours } from '../lib/sky';
import { whenNow } from '../lib/when';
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

    /** New text means a new layout, even when the words are the same. */
    const write = (el: HTMLElement, text: string) => {
        if (el.textContent !== text) el.textContent = text;
    };

    // What each stop stands in front of, and how much of each scene shows now.
    const scenes = new Map<string, HTMLElement[]>();
    scene.el.querySelectorAll<HTMLElement>('[data-scene]').forEach((el) => {
        const key = el.dataset.scene!;
        scenes.set(key, [...(scenes.get(key) ?? []), el]);
    });
    const water = scene.el.querySelector<HTMLElement>('.sky-water');
    const places = stops.map((el) => el.dataset.in ?? 'bridge');
    const weights = new Map([...scenes.keys()].map((key) => [key, key === 'bridge' ? 1 : 0]));

    /** Moves each scene toward its share. True once they are all there. */
    const settle = (from: string, to: string, share: number, step: number) => {
        let settled = true;
        let sea = 0;
        for (const [key, els] of scenes) {
            const goal = (key === from ? 1 - share : 0) + (key === to ? share : 0);
            let weight = weights.get(key)!;
            weight += (goal - weight) * step;
            if (Math.abs(goal - weight) < 0.004) weight = goal;
            else settled = false;
            weights.set(key, weight);
            if (els.some((el) => el.dataset.wet === 'true')) sea += weight;
            // Two scenes overlap at full strength, so the sky never shows through both.
            const shown = Math.min(1, weight * 2).toFixed(3);
            for (const el of els) {
                // Even the same value restyles the scene, so write only what changed.
                const hide = weight === 0;
                if (el.hidden !== hide) el.hidden = hide;
                if (el.style.getPropertyValue('--shown') !== shown) el.style.setProperty('--shown', shown);
            }
        }
        // On land there is no water behind the trees.
        const depth = String(Math.min(1, Math.round(sea * 2000) / 1000));
        if (water && water.style.opacity !== depth) water.style.opacity = depth;
        return settled;
    };

    let moments: number[] = [];
    let hours: number[] = [];
    let centers: number[] = [];

    const heroTitle = root.querySelector<HTMLElement>('[data-hero-title]');
    const heroText = root.querySelector<HTMLElement>('[data-hero-text]');
    const heroList = root.querySelector<HTMLElement>('.hero-events');
    const heroEvents = [...root.querySelectorAll<HTMLElement>('[data-hero-event]')];

    const writeWhen = (el: HTMLElement, { state, tag, words }: ReturnType<typeof whenNow>) => {
        const text = [tag, ...words].filter(Boolean).join(' ');
        if (el.textContent!.replace(/\s+/g, ' ').trim() === text) return;
        const parts = words.map((word) => {
            const part = document.createElement('span');
            part.textContent = word;
            return part;
        });
        if (tag) {
            const mark = document.createElement('span');
            mark.className = 'when-tag';
            mark.dataset.live = String(state === 'live');
            mark.textContent = tag;
            parts.unshift(mark);
        }
        el.replaceChildren(...parts.flatMap((part) => [part, ' ']));
    };

    /** Events start and end while the page is open, or while it sat in a cache. */
    const readEvents = (now: number) => {
        const today = String(dayNumber(now));
        const events = stops
            .filter((el) => el.dataset.starts)
            .map((el) => ({ el, when: whenNow(el.dataset.starts!, el.dataset.ends, now) }));
        for (const { el, when } of events) {
            const start = Date.parse(el.dataset.starts!);
            const live = when.state === 'live';
            el.dataset.moment = live ? 'now' : String(start);
            el.dataset.day = live ? today : String(dayNumber(start));
            writeWhen(el.querySelector<HTMLElement>('[data-when]')!, when);
        }
        // No events: the server said why, and nothing here can change it.
        if (events.length === 0 || !heroTitle || !heroText) return;

        const near = events.filter(({ when }) => when.tag);
        const named = near.slice(0, HERO_EVENTS);
        for (const line of heroEvents) {
            const event = named.find(({ el }) => el.id === line.dataset.heroEvent);
            line.hidden = !event;
            if (!event) continue;
            // The heading says today, so only a running event gets a tag.
            const tag = event.when.state === 'live' ? event.when.tag : null;
            writeWhen(line.querySelector<HTMLElement>('[data-when]')!, { ...event.when, tag });
        }
        if (heroList) heroList.hidden = named.length === 0;
        const copy = heroCopy(
            events.map(({ when }) => when.state),
            Number(heroText.dataset.unlisted),
        );
        if (heroTitle.textContent!.trim() !== copy.title) heroTitle.textContent = copy.title;
        if (heroText.textContent!.trim() !== copy.text) heroText.textContent = copy.text;

        // The first mark is today's. A page from a cache may have another for the same day.
        const [first, ...others] = marks;
        if (!first) return;
        stops[0].dataset.day = first.dataset.mark = today;
        first.setAttribute('href', `#${near[0]?.el.id ?? 'now'}`);
        write(first.querySelector('span')!, near[0] && near[0].when.state !== 'live' ? 'Today' : 'Now');
        for (const mark of others) mark.hidden = Number(mark.dataset.mark) <= Number(today);
    };

    // Stops marked "now" follow the clock; cached HTML can be hours old.
    const readMoments = () => {
        const now = Date.now();
        readEvents(now);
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
            from: places[i],
            to: places[next],
            share: eased,
            hours: hours[i] + (hours[next] - hours[i]) * eased,
            moment: moments[i] + (moments[next] - moments[i]) * eased,
            drift: centers.length > 1 ? (i + raw) / (centers.length - 1) : 0,
            // Stars dim behind text and come out in the space between stops.
            clear: 0.4 + 0.6 * Math.min(1, Math.min(raw, 1 - raw) * 3),
        };
    };

    let before = 0;
    let running = false;

    // A phone that can't draw the sky in every frame draws it in every other
    // one, so the page itself scrolls smoothly. It stays that way for the visit.
    const SLOW_FRAME = 24;
    let last = 0;
    let slow = 0;
    let half = false;
    let skip = false;

    const frame = (time: number) => {
        slow = Math.max(0, slow + (time - last > SLOW_FRAME ? 1 : -1));
        last = time;
        half ||= slow >= 6;
        skip = half && !skip;
        if (skip) return void requestAnimationFrame(frame);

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
        const settled = settle(to.from, to.to, to.share, still.matches ? 1 : 1 - Math.exp(-7 * seconds));
        const arrived = settled && shown.hours === to.hours && shown.moment === to.moment;

        if (!still.matches) scene.set('--drift', to.drift.toFixed(3));
        scene.set('--clear', to.clear.toFixed(3));
        // The Moon and stars use the real date; the Sun uses the folded hours.
        scene.draw(shown.moment, ((shown.hours % 24) + 24) % 24);

        // In flight the minutes are a blur, so round them to a readable tick.
        const midnight = Math.floor((shown.moment + 8 * HOUR) / (24 * HOUR)) * 24 * HOUR - 8 * HOUR;
        const tick = arrived
            ? shown.moment
            : midnight + Math.round(((((shown.hours % 24) + 24) % 24) * 60) / 5) * 5 * 60_000;
        write(clockTime, timeFormat.format(tick));
        write(clockDate, dateFormat.format(shown.moment));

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
        before = last = performance.now();
        skip = true;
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
            to.querySelector<HTMLElement>('h2 a')?.focus({ preventScroll: true });
            if (!still.matches) {
                to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
            }
        }),
    );
}
