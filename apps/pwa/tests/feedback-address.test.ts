import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ NOTION_API_KEY: 'key', NOTION_DATABASE_ID: 'db' }));
const create = vi.fn();
vi.mock('@notionhq/client', () => ({
    Client: class {
        pages = { create };
    },
}));
const { POST } = await import('../src/pages/api/feedback');
const { withoutHash } = await import('../src/lib/page-address');

const SITE = 'https://www.getcebby.com';
beforeEach(() => void create.mockReset());

it('keeps the page and its search, and drops what is after the #', () => {
    expect(withoutHash(`${SITE}/search?q=ai#part`)).toBe(`${SITE}/search?q=ai`);
    expect(withoutHash('')).toBe('');
});

it('never stores the part after the #, whatever the browser sent', async () => {
    const response: Response = await (POST as any)({
        locals: {},
        request: new Request(`${SITE}/api/feedback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: SITE, Referer: `${SITE}/c#private-part` },
            body: JSON.stringify({
                message: 'Hello',
                context: { pageUrl: `${SITE}/a?x=1#private-part`, pagePath: '/a?x=1#private-part', referrer: `${SITE}/b#private-part` },
            }),
        }),
    });
    expect(response.status).toBe(200);
    const stored = JSON.stringify(create.mock.calls);
    expect(stored).toContain(`URL: ${SITE}/a?x=1`);
    expect(stored).toContain(`Referrer: ${SITE}/b`);
    expect(stored).not.toContain('private-part');
});

it('does not send it from the form either', () => {
    const form = readFileSync(new URL('../src/components/FeedbackForm.astro', import.meta.url), 'utf8');
    expect(form).toContain('pageUrl: withoutHash(window.location.href)');
    expect(form).toContain('referrer: withoutHash(document.referrer)');
});
