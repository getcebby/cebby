/**
 * The shapes the public API sends. The types, the OpenAPI file and the tests all
 * come from here, so the published description can't drift from the answers.
 * Within v1, add fields but never rename or remove one.
 */
import { z } from 'zod';
import { COMMUNITIES, TOPICS } from '../data/communities';

const SITE = 'https://www.getcebby.com';
export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 500;
export const WHEN = ['all', 'upcoming', 'past'] as const;

const time = z.iso.datetime({ offset: true });
const generated_at = time.describe('When Cebby read this from its database.');

export const eventSchema = z.strictObject({
    id: z.string().describe('Permanent. Save this one.'),
    slug: z.string().nullable().describe('Can change when an event is renamed.'),
    name: z.string(),
    url: z.url().describe('The event on Cebby.'),
    start_time: time.describe('In Cebu time, +08:00.'),
    end_time: time.nullable(),
    status: z.enum(['published', 'cancelled']),
    format: z.enum(['in_person', 'online', 'hybrid']),
    is_free: z.boolean().nullable().describe('null when Cebby does not know.'),
    location: z.string().nullable(),
    city: z.string().nullable(),
    coordinates: z.strictObject({ latitude: z.number(), longitude: z.number() }).nullable(),
    organizers: z
        .array(
            z.strictObject({
                id: z.string(),
                name: z.string(),
                community_id: z.string().nullable().describe('null when the organizer is not on the communities list.'),
            }),
        )
        .describe('The main organizer comes first.'),
    sources: z
        .array(z.strictObject({ source: z.string(), url: z.string().nullable() }))
        .describe('Where Cebby found the event. The main source comes first.'),
});

export const communitySchema = z.strictObject({
    id: z.string().describe('Permanent.'),
    name: z.string(),
    description: z.string().nullable(),
    topics: z.array(z.enum(TOPICS)),
    link: z.url().nullable().describe('Where to follow the community.'),
    logo: z.url().nullable(),
    organizer_ids: z.array(z.string()).describe('Every organizer id this community posts events under.'),
    event_count: z.int().describe('Cancelled events count too.'),
    last_event_at: time.nullable().describe('When its latest event started.'),
    next_event_at: time.nullable().describe('When its next event starts, or started if it is on now.'),
});

export const eventsAnswer = z.strictObject({
    generated_at,
    total: z.int().describe('How many events match, on all pages.'),
    next: z.url().nullable().describe('The next page, or null on the last one.'),
    events: z.array(eventSchema),
});
export const eventAnswer = z.strictObject({ generated_at, event: eventSchema });
export const communitiesAnswer = z.strictObject({
    generated_at,
    total: z.int(),
    communities: z.array(communitySchema),
});
export const communityAnswer = z.strictObject({ generated_at, community: communitySchema });

export const ERROR_CODES = ['invalid_parameter', 'not_found', 'method_not_allowed', 'unavailable'] as const;
export const errorAnswer = z.strictObject({
    error: z.strictObject({
        code: z.enum(ERROR_CODES).describe('For your code to check.'),
        message: z.string().describe('For people. The wording can change.'),
    }),
});

export type ApiEvent = z.infer<typeof eventSchema>;
export type ApiCommunity = z.infer<typeof communitySchema>;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** OpenAPI 3.1 uses plain JSON Schema, so Zod can write that part. */
export function openApi() {
    const body = (schema: z.ZodType) => {
        const { $schema: _, ...rest } = z.toJSONSchema(schema, {
            // The tests are strict about unknown fields. Sites must not be, since v1 may gain some.
            override: ({ jsonSchema }) => void delete jsonSchema.additionalProperties,
        });
        return { 'application/json': { schema: rest } };
    };
    const failure = (description: string) => ({ description, content: body(errorAnswer) });
    const operation = (
        operationId: string,
        summary: string,
        answer: z.ZodType,
        parameters: object[],
        failures: object,
    ) => ({
        get: {
            operationId,
            summary,
            parameters,
            responses: {
                200: { description: 'OK', content: body(answer) },
                ...failures,
                503: failure('Cebby could not read its events. Try again in a minute.'),
            },
        },
    });
    const query = (name: string, description: string, schema: object) => ({ name, in: 'query', description, schema });
    const id = (description: string) => [
        { name: 'id', in: 'path', required: true, description, schema: { type: 'string' } },
    ];

    return {
        openapi: '3.1.0',
        info: {
            title: 'Cebby API',
            version: '1.0.0',
            description:
                'Tech events and communities in Cebu. Free, no key needed. Say that the events come from Cebby, with a link.',
            contact: { email: 'hello@getcebby.com', url: `${SITE}/developers` },
            termsOfService: `${SITE}/terms`,
        },
        servers: [{ url: `${SITE}/api/v1` }],
        security: [],
        paths: {
            '/events': operation(
                'listEvents',
                'List events. Upcoming ones come soonest first, others newest first.',
                eventsAnswer,
                [
                    query('when', 'Which events to list.', { type: 'string', enum: WHEN, default: 'all' }),
                    query('community', 'Only events of this community.', {
                        type: 'string',
                        examples: [COMMUNITIES[0].id],
                    }),
                    query('from', 'First day, in Cebu time.', { type: 'string', format: 'date' }),
                    query('to', 'Last day, in Cebu time.', { type: 'string', format: 'date' }),
                    query('limit', 'Events per page.', {
                        type: 'integer',
                        minimum: 1,
                        maximum: MAX_LIMIT,
                        default: DEFAULT_LIMIT,
                    }),
                    query('page', 'Which page.', { type: 'integer', minimum: 1, default: 1 }),
                ],
                { 400: failure('A parameter is wrong. The message says which.') },
            ),
            '/events/{id}': operation('getEvent', 'Get one event.', eventAnswer, id('The id or slug of an event.'), {
                404: failure('No such event.'),
            }),
            '/communities': operation('listCommunities', 'List communities.', communitiesAnswer, [], {}),
            '/communities/{id}': operation(
                'getCommunity',
                'Get one community.',
                communityAnswer,
                id('The id of a community.'),
                { 404: failure('No such community.') },
            ),
        },
    };
}
