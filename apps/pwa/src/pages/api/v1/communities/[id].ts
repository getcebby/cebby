import { endpoint, failure, json, otherMethods, withActivity } from '../../../../lib/public-api';

export const prerender = false;

export const GET = endpoint(({ generated_at, events, communities }, { params }) => {
    const community = communities.find(({ id }) => id === params.id);
    return community
        ? json({ generated_at, community: withActivity(community, events) })
        : failure('not_found', 'No community has this id. See /api/v1/communities');
});

export const HEAD = GET;
export const ALL = otherMethods;
