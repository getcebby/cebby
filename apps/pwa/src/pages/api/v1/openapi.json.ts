import { json, otherMethods } from '../../../lib/public-api';
import { openApi } from '../../../lib/public-api-schema';

export const prerender = false;

export const GET = () => json(openApi());

export const HEAD = GET;
export const ALL = otherMethods;
