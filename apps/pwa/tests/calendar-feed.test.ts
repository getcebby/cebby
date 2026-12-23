import { expect, it, vi } from 'vitest';

const query = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('../src/lib/supabase', () => {
    const builder: any = new Proxy(
        {},
        {
            get(_target, prop) {
                if (prop === 'then')
                    return (resolve: (value: unknown) => void) => resolve({ data: query.rows, error: null });
                return () => builder;
            },
        },
    );
    return { supabase: { from: () => builder } };
});

const { GET } = await import('../src/pages/api/calendar');
const feed = async () => (await GET({ request: new Request('https://www.getcebby.com/api/calendar') } as never)).text();
const row = {
    id: 7,
    slug: 'demo',
    name: 'Demo',
    start_time: '2026-12-29T05:00:00Z',
    end_time: null,
    status: 'published',
};

it('gives an event the same id every time, so calendars update it instead of adding a copy', async () => {
    query.rows = [row];
    const uid = (ics: string) => /^UID:(.+)$/m.exec(ics)?.[1].trim();
    const first = uid(await feed());
    query.rows = [{ ...row, start_time: '2026-12-30T05:00:00Z' }];
    expect(first).toBeTruthy();
    expect(uid(await feed())).toBe(first);
});

it('tells calendars when an event is cancelled', async () => {
    query.rows = [{ ...row, status: 'cancelled' }];
    expect(await feed()).toContain('STATUS:CANCELLED');
});
