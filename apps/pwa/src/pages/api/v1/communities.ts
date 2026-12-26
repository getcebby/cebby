import { endpoint, isOver, json, preflight } from '../../../lib/public-api';

export const prerender = false;

export const GET = endpoint(({ generated_at, events, communities }) => {
    const now = Date.now();
    const list = communities.map((community) => {
        const own = events.filter((event) =>
            event.organizers.some(({ community_id }) => community_id === community.id),
        );
        // Events are stored soonest first.
        return {
            ...community,
            event_count: own.length,
            last_event_at: own.findLast((event) => Date.parse(event.start_time) <= now)?.start_time ?? null,
            next_event_at: own.find((event) => event.status !== 'cancelled' && !isOver(event, now))?.start_time ?? null,
        };
    });
    return json({ generated_at, total: list.length, communities: list });
});

export const OPTIONS = preflight;
