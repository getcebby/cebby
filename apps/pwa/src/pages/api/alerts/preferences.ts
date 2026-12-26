import type { APIRoute } from 'astro';
import { alertRoute, setTopics } from '../../../lib/alerts';

export const prerender = false;

export const POST: APIRoute = alertRoute(setTopics);
