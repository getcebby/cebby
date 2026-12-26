/**
 * What the operator typed as a Luma account's page, as the bare path stored on
 * accounts.discovery_path: a vanity slug, user/<handle> or calendar/cal-...
 * An empty input means "clear it" (path: null).
 */
export function parseLumaPath(raw: string): { path: string | null } | { error: string } {
    const input = raw.trim();
    if (!input) return { path: null };

    const path = input
        .replace(/^(?:https?:\/\/)?(?:www\.)?(?:luma\.com|lu\.ma)(?=\/|$)/i, '')
        .replace(/[?#].*$/, '')
        .replace(/^\/+|\/+$/g, '');

    // A link to any other site still has its https:// here, so it doesn't match.
    if (/^(?:(?:user|calendar)\/)?[\w.-]+$/.test(path) && !/^(?:user|calendar)$/i.test(path)) return { path };
    return { error: `"${input}" isn't a Luma page. Use a luma.com link, a slug, user/<handle> or calendar/cal-….` };
}
