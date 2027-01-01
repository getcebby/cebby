import { endpoint, failure, json, otherMethods } from '../../../../lib/public-api';

export const prerender = false;

/** One event, by its id or its slug. */
export const GET = endpoint(({ generated_at, events }, { params }) => {
    const event = events.find(({ id, slug }) => id === params.id || slug === params.id);
    return event ? json({ generated_at, event }) : failure('not_found', 'No event has this id or slug.');
});

export const HEAD = GET;
export const ALL = otherMethods;
