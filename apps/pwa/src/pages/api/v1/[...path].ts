import type { APIRoute } from 'astro';
import { failure, json, otherMethods } from '../../../lib/public-api';

export const prerender = false;

/** The start of the API, and a JSON answer for any address that isn't part of it. */
export const GET: APIRoute = ({ params, site }) => {
    if (params.path) return failure('not_found', 'Nothing here. See https://www.getcebby.com/developers');
    const link = (path: string) => new URL(path, site).href;
    return json({
        events: link('/api/v1/events'),
        communities: link('/api/v1/communities'),
        openapi: link('/api/v1/openapi.json'),
        documentation: link('/developers'),
    });
};

export const HEAD = GET;
export const ALL = otherMethods;
