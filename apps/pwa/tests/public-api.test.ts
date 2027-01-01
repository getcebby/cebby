import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../src/lib/public-api-schema';

const db = vi.hoisted(() => ({
    communities: [] as any[],
    events: [] as any[],
    accounts: [] as any[],
    error: null as unknown,
    reads: 0,
    wait: null as Promise<void> | null,
}));
vi.mock('../src/lib/supabase', () => ({
    supabase: {
        from(table: 'communities' | 'events' | 'accounts') {
            let range = [0, 999];
            const builder: any = {
                then(resolve: (value: unknown) => void) {
                    db.reads++;
                    const answer = () =>
                        resolve({ data: db.error ? null : db[table].slice(range[0], range[1] + 1), error: db.error });
                    if (db.wait) void db.wait.then(answer);
                    else answer();
                },
                range(from: number, to: number) {
                    range = [from, to];
                    return builder;
                },
            };
            for (const method of ['select', 'in', 'order', 'abortSignal']) builder[method] = () => builder;
            return builder;
        },
    },
}));

const events = await import('../src/pages/api/v1/events/index');
const oneEvent = await import('../src/pages/api/v1/events/[id]');
const communities = await import('../src/pages/api/v1/communities/index');
const oneCommunity = await import('../src/pages/api/v1/communities/[id]');
const openapi = await import('../src/pages/api/v1/openapi.json');
const rest = await import('../src/pages/api/v1/[...path]');

const get = async (route: { GET: (context: any) => Promise<Response> }, query = '', params = {}, locals = {}) => {
    const response = await route.GET({
        request: new Request(`https://www.getcebby.com/api/v1/events${query}`),
        params,
        locals,
    });
    return { response, status: response.status, body: (await response.json()) as any };
};
const names = async (query: string) => (await get(events, query)).body.events.map((e: any) => e.name);

const account = (account_id: string, name: string, extra = {}) => ({
    account_id,
    name,
    organization_id: null,
    community_id: null,
    primary_photo: null,
    ...extra,
});
const event = (id: number, name: string, start_time: string, hosts: any[] = [], extra = {}) => ({
    id,
    slug: `${name.toLowerCase()}--${id}`,
    name,
    start_time,
    end_time: null,
    status: 'published',
    format: 'in_person',
    is_free: null,
    location: null,
    city: null,
    location_details: null,
    primary_source_link_id: null,
    organizers: hosts.map((accounts, position) => ({ position, accounts })),
    source_links: [],
    ...extra,
});

const pizzapy = account('107049890702460', 'PizzaPy', { organization_id: 8, community_id: 'pizzapy' });
const pizzapyNew = account('brand-new', 'PizzaPy again', { organization_id: 8 });
const campus = account('aws-sbg-at-a-new-campus', 'AWS SBG at a New Campus');
const venue = account('999', 'Some Venue');

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-26T09:00:00Z'), toFake: ['Date'] });
    db.error = null;
    db.reads = 0;
    db.wait = null;
    const community = { description: null, topics: ['Web'], link: 'https://pizzapy.ph/', account_prefixes: [] };
    db.communities = [
        { ...community, id: 'aws-students', name: 'AWS student groups', link: null, account_prefixes: ['aws-sbg-at-'] },
        { ...community, id: 'pizzapy', name: 'PizzaPy' },
    ];
    db.accounts = [pizzapy, pizzapyNew, campus, venue];
    db.events = [
        event(1, 'Old', '2020-01-01T05:00:00+00:00', [pizzapy]),
        // 6 AM on the 2nd in Cebu, still the 1st in UTC.
        event(2, 'Early', '2026-02-01T22:00:00+00:00', [venue, pizzapyNew]),
        event(3, 'Now', '2026-12-26T08:00:00+00:00', [venue]),
        event(4, 'Soon', '2026-12-29T05:00:00+00:00', [campus]),
    ];
});

describe('events', () => {
    it('lists what is on or coming soonest first, and the rest newest first', async () => {
        expect(await names('?when=upcoming')).toEqual(['Now', 'Soon']);
        expect(await names('?when=past')).toEqual(['Early', 'Old']);
        expect(await names('')).toEqual(['Soon', 'Now', 'Early', 'Old']);
    });

    it('can be read by a page on another site, errors included', async () => {
        for (const query of ['', '?when=never']) {
            const { response } = await get(events, query);
            expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        }
        const request = new Request('https://www.getcebby.com/api/v1/events', { method: 'OPTIONS' });
        expect(events.ALL({ request }).headers.get('Access-Control-Allow-Origin')).toBe('*');
    });

    it('writes times in Cebu time and filters by the day in Cebu', async () => {
        const { body } = await get(events, '?from=2026-02-02&to=2026-02-02');
        expect(body.events[0].start_time).toBe('2026-02-02T06:00:00+08:00');
        expect(await names('?to=2026-02-01')).toEqual(['Old']);
    });

    it('finds a community under every account it has', async () => {
        expect(await names('?community=pizzapy')).toEqual(['Early', 'Old']);
        expect(await names('?community=aws-students')).toEqual(['Soon']);
        const { body } = await get(events, '?community=pizzapy');
        expect(body.events[0].organizers).toEqual([
            { id: '999', name: 'Some Venue', community_id: null },
            { id: 'brand-new', name: 'PizzaPy again', community_id: 'pizzapy' },
        ]);
    });

    it('pages through everything by following next', async () => {
        const seen: string[] = [];
        let query: string | null = '?limit=3';
        while (query) {
            const { body } = await get(events, query);
            expect(body.total).toBe(4);
            seen.push(...body.events.map((e: any) => e.id));
            query = body.next && new URL(body.next).search;
        }
        expect(seen).toEqual(['4', '3', '2', '1']);
    });

    it('reads past the 1,000 rows the database sends at a time', async () => {
        db.events = Array.from({ length: 1001 }, (_, i) => event(i, `E${i}`, '2020-01-01T05:00:00+00:00'));
        expect((await get(events)).body.total).toBe(1001);

        // PizzaPy's accounts come last, on the second page.
        db.accounts = Array.from({ length: 1000 }, (_, i) => account(`a${i}`, `A${i}`)).concat(pizzapy);
        db.events = [event(1, 'Old', '2020-01-01T05:00:00+00:00', [pizzapy])];
        expect(await names('?community=pizzapy')).toEqual(['Old']);
    });

    it.each([
        'when=soon',
        'community=nope',
        'from=2026-02-30',
        'to=today',
        'limit=0',
        'limit=501',
        'page=-1',
        'page=x',
    ])('refuses ?%s and says why', async (query) => {
        const { status, body } = await get(events, `?${query}`);
        expect(status).toBe(400);
        expect(schema.errorAnswer.parse(body).error.code).toBe('invalid_parameter');
    });

    it('answers 503 that no cache may keep when the database is down', async () => {
        db.error = { message: 'secret detail' };
        const { status, body, response } = await get(events);
        expect(status).toBe(503);
        expect(schema.errorAnswer.parse(body).error.code).toBe('unavailable');
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(JSON.stringify(body)).not.toContain('secret');
    });

    describe('with a cache', () => {
        const MINUTE = 60_000;
        const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
        let work: Promise<unknown>[];
        let locals: object;
        const ask = async () => {
            const answer = await get(events, '', {}, locals);
            await Promise.all(work);
            return answer;
        };

        beforeEach(() => {
            vi.stubGlobal('__DATE__', 'build');
            vi.stubEnv('DEV', false);
            work = [];
            const kept = new Map<string, { response: Response; until: number }>();
            locals = {
                runtime: {
                    caches: {
                        default: {
                            match: async (key: string) => {
                                const entry = kept.get(key);
                                return entry && entry.until > Date.now() ? entry.response.clone() : undefined;
                            },
                            put: async (key: string, response: Response) => {
                                const seconds = Number(
                                    response.headers.get('Cache-Control')!.match(/max-age=(\d+)/)![1],
                                );
                                kept.set(key, { response, until: Date.now() + seconds * 1000 });
                            },
                        },
                    },
                    ctx: { waitUntil: (promise: Promise<unknown>) => work.push(promise) },
                },
            };
        });
        afterEach(() => {
            vi.unstubAllGlobals();
            vi.unstubAllEnvs();
        });

        it('reads the database once, then again when the copy is 15 minutes old', async () => {
            const first = await ask();
            expect(db.reads).toBe(3);
            later(14 * MINUTE);
            expect((await ask()).body.generated_at).toBe(first.body.generated_at);
            expect(db.reads).toBe(3);
            later(2 * MINUTE);
            expect((await ask()).body.generated_at).not.toBe(first.body.generated_at);
            expect(db.reads).toBe(6);
        });

        it('answers the others from the old copy while one request renews it', async () => {
            const { generated_at } = (await ask()).body;
            later(16 * MINUTE);
            let finish = () => {};
            db.wait = new Promise<void>((resolve) => (finish = resolve));
            const renewing = ask();
            await vi.waitFor(() => expect(db.reads).toBe(6));
            const others = await Promise.all([ask(), ask(), ask()]);
            expect(others.map(({ body }) => body.generated_at)).toEqual([generated_at, generated_at, generated_at]);
            expect(db.reads).toBe(6);
            finish();
            expect((await renewing).body.generated_at).not.toBe(generated_at);
        });

        it('sends the old copy while the database is down, and tries it once a minute', async () => {
            await ask();
            later(3 * 60 * MINUTE);
            db.error = { message: 'down' };
            for (let i = 0; i < 5; i++) expect((await ask()).body.total).toBe(4);
            expect(db.reads).toBe(6);
            later(MINUTE);
            db.error = null;
            expect((await ask()).body.generated_at).toBe('2026-12-26T20:01:00+08:00');
        });

        it('tries once a minute too when there is no copy to send', async () => {
            db.error = { message: 'down' };
            for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(503);
            expect(db.reads).toBe(3);
            later(MINUTE);
            db.error = null;
            expect((await ask()).status).toBe(200);
        });
    });
});

describe('one event', () => {
    it('is found by id or slug', async () => {
        expect((await get(oneEvent, '', { id: '4' })).body.event.name).toBe('Soon');
        expect((await get(oneEvent, '', { id: 'soon--4' })).body.event.id).toBe('4');
        expect((await get(oneEvent, '', { id: '404' })).status).toBe(404);
    });
});

describe('communities', () => {
    const find = async (id: string) =>
        (await get(communities)).body.communities.find((community: any) => community.id === id);

    it('counts events across a community and says when it was last and next active', async () => {
        db.events.push(event(5, 'Off', '2026-12-28T05:00:00+00:00', [campus], { status: 'cancelled' }));
        db.events.sort((a, b) => a.start_time.localeCompare(b.start_time));
        expect(await find('pizzapy')).toMatchObject({
            event_count: 2,
            last_event_at: '2026-02-02T06:00:00+08:00',
            next_event_at: null,
            organizer_ids: ['107049890702460', 'brand-new'],
        });
        // The cancelled one is sooner, but nobody can go to it.
        expect((await find('aws-students')).next_event_at).toBe('2026-12-29T13:00:00+08:00');
    });

    it('never gives a logo address that stops working after some days', async () => {
        db.accounts = [
            { ...pizzapy, primary_photo: 'https://scontent-sin2-3.xx.fbcdn.net/v/logo.jpg?oe=1' },
            { ...pizzapyNew, primary_photo: 'https://images.getcebby.com/partners/pizzapy.png' },
        ];
        expect((await find('pizzapy')).logo).toBe('https://images.getcebby.com/partners/pizzapy.png');
        db.accounts.pop();
        expect((await find('pizzapy')).logo).toBeNull();
    });

    it('keeps an account where it was put, whatever its prefix or organization says', async () => {
        db.accounts = [
            pizzapy,
            { ...pizzapyNew, community_id: 'aws-students' },
            { ...campus, community_id: 'pizzapy' },
        ];
        expect((await find('pizzapy')).organizer_ids).toEqual([pizzapy.account_id, campus.account_id]);
        expect((await find('aws-students')).organizer_ids).toEqual([pizzapyNew.account_id]);
    });
});

describe('what the API promises', () => {
    it('sends exactly the shapes it publishes', async () => {
        db.events.push(
            event(6, 'Full', '2027-01-10T05:00:00+00:00', [pizzapy, venue], {
                end_time: '2027-01-10T09:00:00+00:00',
                status: 'cancelled',
                is_free: true,
                location: 'IT Park',
                city: 'Cebu City',
                location_details: { latitude: '10.3', longitude: '123.9' },
                source_links: [{ id: 1, source: 'luma', url: 'https://luma.com/x' }],
            }),
        );
        schema.eventsAnswer.parse((await get(events, '?limit=2')).body);
        const { event: full } = schema.eventAnswer.parse((await get(oneEvent, '', { id: '6' })).body);
        expect(full.coordinates).toEqual({ latitude: 10.3, longitude: 123.9 });
        schema.communitiesAnswer.parse((await get(communities)).body);
        schema.communityAnswer.parse((await get(oneCommunity, '', { id: 'pizzapy' })).body);
        for (const route of [oneEvent, oneCommunity, rest]) {
            const { status, body } = await get(route as never, '', { id: 'nope', path: 'nope' });
            expect(status).toBe(404);
            expect(schema.errorAnswer.parse(body).error.code).toBe('not_found');
        }
    });

    it('answers HEAD like GET on every address', () => {
        for (const route of [events, oneEvent, communities, oneCommunity, openapi, rest])
            expect(route.HEAD).toBe(route.GET);
    });

    it('refuses to be written to', () => {
        const request = new Request('https://www.getcebby.com/api/v1/events', { method: 'DELETE' });
        const response = events.ALL({ request });
        expect(response.status).toBe(405);
        expect(response.headers.get('Allow')).toContain('GET');
    });

    it('describes every address in the OpenAPI file', async () => {
        const file = (await openapi.GET().json()) as any;
        expect(Object.keys(file.paths)).toEqual(['/events', '/events/{id}', '/communities', '/communities/{id}']);
        const answer = file.paths['/events'].get.responses[200].content['application/json'].schema;
        expect(answer.properties.events.items.required).toContain('start_time');
        // A site that checks answers against this file must not break when a field is added.
        expect(JSON.stringify(file)).not.toContain('"additionalProperties":false');
    });
});
