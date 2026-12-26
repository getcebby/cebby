/** What to do with a page that opened from the visitor's device. No DOM in here. */
export interface Copy {
    /** When the server made it. */
    renderedAt: number;
    /** detailsVersion of its events. Empty on pages without any. */
    version: string;
}

/** Older than this, a page is worth swapping even when its events are the same: "today" may be over. */
export const OLD_MS = 10 * 60_000;

export type Step = 'wait' | 'done' | 'swap' | 'tell-updated' | 'tell-removed';

/**
 * `latest` is the copy kept on the device now, or undefined when the server
 * said the page is gone.
 */
export function nextStep(mine: Copy, latest: Copy | undefined, used: boolean): Step {
    if (!latest) return used ? 'tell-removed' : 'swap';
    if (latest.renderedAt <= mine.renderedAt) return 'wait';
    if (latest.version !== mine.version) return used ? 'tell-updated' : 'swap';
    return !used && latest.renderedAt - mine.renderedAt > OLD_MS ? 'swap' : 'done';
}

export function readCopy(html: string): Copy {
    const meta = (name: string) => html.match(new RegExp(`<meta name="${name}" content="([^"]*)"`))?.[1] ?? '';
    // A page that moved is kept as an empty redirect. It counts as newer, so it is followed.
    return { renderedAt: Number(meta('rendered-at') || Infinity), version: meta('details-version') };
}

const day = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });
const clock = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' });

export function savedNote(renderedAt: number, now = Date.now()): string {
    const today = day.format(renderedAt) === day.format(now) && now - renderedAt < 86_400_000;
    const when = today ? `today at ${clock.format(renderedAt).replace(/\s/, '\u00a0')}` : day.format(renderedAt);
    return `You're offline. Saved ${when}. Details may have changed.`;
}
