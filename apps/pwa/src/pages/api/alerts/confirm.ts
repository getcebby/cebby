import type { APIRoute } from 'astro';
import { alertRoute, confirm } from '../../../lib/alerts';

export const prerender = false;

export const POST: APIRoute = alertRoute(confirm);
