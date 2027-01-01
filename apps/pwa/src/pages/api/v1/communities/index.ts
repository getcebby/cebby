import { endpoint, json, otherMethods, withActivity } from '../../../../lib/public-api';

export const prerender = false;

export const GET = endpoint(({ generated_at, events, communities }) =>
    json({
        generated_at,
        total: communities.length,
        communities: communities.map((community) => withActivity(community, events)),
    }),
);

export const HEAD = GET;
export const ALL = otherMethods;
