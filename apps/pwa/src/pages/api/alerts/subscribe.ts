import type { APIRoute } from 'astro';
import { alertRoute, subscribe } from '../../../lib/alerts';

export const prerender = false;

export const POST: APIRoute = alertRoute(subscribe);
