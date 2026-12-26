import { endpoint, json, preflight } from '../../../../lib/public-api';

export const prerender = false;

/** One event, by its id or its slug. */
export const GET = endpoint(({ generated_at, events }, { params }) => {
    const event = events.find(({ id, slug }) => id === params.id || slug === params.id);
    return event ? json({ generated_at, event }) : json({ error: 'Event not found' }, 404);
});

export const OPTIONS = preflight;
