import type { APIRoute } from 'astro';
import { alertRoute, unsubscribe } from '../../../lib/alerts';

export const prerender = false;

export const POST: APIRoute = alertRoute(unsubscribe);
