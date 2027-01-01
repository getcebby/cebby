import { assertEquals, assertMatch } from 'jsr:@std/assert';
import { requireInternalCall } from '../supabase/shared/internal-call.ts';

const request = (key?: string) =>
    new Request('https://local.test', {
        method: 'POST',
        headers: key === undefined ? {} : { 'x-cebby-internal-key': key },
        body: 'not json',
    });

Deno.test('internal call accepts the right key without consuming the body', async () => {
    const req = request('test-key');
    assertEquals(await requireInternalCall(req, async () => 'test-key'), null);
    assertEquals(req.bodyUsed, false);
});

Deno.test('internal call rejects missing, blank and wrong keys', async () => {
    for (const key of [undefined, '', 'wrong-key', 'short', 'test-key-longer', 'tést-key']) {
        const req = request(key);
        assertEquals((await requireInternalCall(req, async () => 'test-key'))?.status, 401);
        assertEquals(req.bodyUsed, false);
    }
});

Deno.test('internal call returns 503 for absent, blank or unreadable expected keys', async () => {
    const readers = [
        async () => null,
        async () => '',
        async () => ' \t\n',
        () => Promise.reject(new Error('private database detail')),
        () => {
            throw new Error('private configuration detail');
        },
    ];
    for (const read of readers) {
        for (const key of [undefined, 'test-key']) {
            const req = request(key);
            const response = await requireInternalCall(req, read);
            assertEquals(response?.status, 503);
            assertEquals(await response?.json(), { error: 'Internal call unavailable' });
            assertEquals(req.bodyUsed, false);
        }
    }
});

Deno.test('internal call rereads the key on every request', async () => {
    let key: string | null = 'first';
    const read = async () => key;
    assertEquals(await requireInternalCall(request('first'), read), null);
    key = 'second';
    assertEquals((await requireInternalCall(request('first'), read))?.status, 401);
    assertEquals(await requireInternalCall(request('second'), read), null);
    key = null;
    assertEquals((await requireInternalCall(request('second'), read))?.status, 503);
});

const receivers = [
    'facebook/fb-scraper',
    'facebook/retrieve-and-sync-to-db-events',
    'luma/luma-scraper',
    'luma/retrieve-and-sync-to-db-luma-events',
    'meetup/meetup-scraper',
    'meetup/retrieve-and-sync-to-db-meetup-events',
    'eventbrite/eventbrite-scraper',
    'eventbrite/retrieve-and-sync-to-db-eventbrite-events',
    'typesense/sync-event',
];

for (const receiver of receivers) {
    Deno.test(`${receiver} checks the internal key before body reads or other work`, async () => {
        const [service, name] = receiver.split('/');
        const source = await Deno.readTextFile(
            new URL(
                `../../${service}/supabase/functions/${name}/index.ts`,
                import.meta.url,
            ),
        );
        assertMatch(
            source,
            /import \{ requireInternalCall \} from '@service\/core\/supabase\/shared\/internal-call.ts';/,
        );
        // Pin the guard as the first statements, including the early return.
        assertMatch(
            source,
            /Deno\.serve\(async \(req\) => \{\s*const denied = await requireInternalCall\(req\);\s*if \(denied\) return denied;/,
        );
        assertEquals(source.indexOf('await requireInternalCall(req)') < source.indexOf('await req.json()'), true);
    });
}
