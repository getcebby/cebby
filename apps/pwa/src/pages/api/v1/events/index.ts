import { endpoint, failure, isOver, json, otherMethods } from '../../../../lib/public-api';
import { DEFAULT_LIMIT, MAX_LIMIT, WHEN } from '../../../../lib/public-api-schema';

export const prerender = false;

const wrong = (message: string) => failure('invalid_parameter', message);

/** A real calendar day, so 2026-02-30 is refused instead of quietly matching nothing. */
const isDay = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value;

export const GET = endpoint(({ generated_at, events, communities }, { request }) => {
    const url = new URL(request.url);
    const param = (name: string) => url.searchParams.get(name) || null;

    const when = param('when') ?? 'all';
    if (!WHEN.some((choice) => choice === when)) return wrong('when must be upcoming, past or all');

    const community = param('community');
    if (community && !communities.some(({ id }) => id === community))
        return wrong(`No community has the id "${community}". See /api/v1/communities`);

    const from = param('from');
    const to = param('to');
    if ((from && !isDay(from)) || (to && !isDay(to))) return wrong('from and to must be dates, such as 2026-01-31');

    const limit = Number(param('limit') ?? DEFAULT_LIMIT);
    const page = Number(param('page') ?? 1);
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT)
        return wrong(`limit must be a whole number from 1 to ${MAX_LIMIT}`);
    if (!Number.isSafeInteger(page) || page < 1) return wrong('page must be a whole number from 1');

    const now = Date.now();
    const found = events.filter((event) => {
        // Times are written in Cebu time, so the first ten characters are the day in Cebu.
        const day = event.start_time.slice(0, 10);
        return (
            (when === 'all' || isOver(event, now) === (when === 'past')) &&
            (!community || event.organizers.some(({ community_id }) => community_id === community)) &&
            (!from || day >= from) &&
            (!to || day <= to)
        );
    });
    // Stored soonest first, which suits what's coming. Otherwise the newest come first.
    if (when !== 'upcoming') found.reverse();

    const start = (page - 1) * limit;
    let next: string | null = null;
    if (start + limit < found.length) {
        url.searchParams.set('page', String(page + 1));
        next = url.href;
    }
    return json({ generated_at, total: found.length, next, events: found.slice(start, start + limit) });
});

export const HEAD = GET;
export const ALL = otherMethods;
