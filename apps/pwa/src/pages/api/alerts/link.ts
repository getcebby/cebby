import type { APIRoute } from 'astro';
import { alertRoute, lookUp } from '../../../lib/alerts';

export const prerender = false;

/** What the link from an email is good for. Changes nothing, so opening a page never confirms or unsubscribes. */
export const POST: APIRoute = alertRoute(lookUp);
