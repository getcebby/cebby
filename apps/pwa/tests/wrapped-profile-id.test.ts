import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it, vi } from 'vitest';
import { isWrappedProfileId } from '../src/lib/wrapped-profile-id';
import ProfilePage from '../src/pages/wrapped/profile/[profileId].astro';

// The PWA plugin provides this module in the real build; the page test doesn't load the plugin.
vi.mock('virtual:pwa-info', () => ({ pwaInfo: undefined }));
// astro.config.mjs defines this at build time.
vi.stubGlobal('__DATE__', '2026-01-01T00:00:00.000Z');

const ID = '3f2b8c1e-9a4d-4e6f-b7c2-1d0e5a9f8b34';

const MALFORMED = [
    '',
    'user',
    'profile-1',
    '3f2b8c1e9a4d4e6fb7c21d0e5a9f8b34', // no hyphens
    '3F2B8C1E-9A4D-4E6F-B7C2-1D0E5A9F8B34', // links are always lowercase
    `{${ID}}`,
    `${ID}0`,
    `${ID.slice(0, -1)}g`,
    ` ${ID}`,
    `${ID}\n`,
    `${ID}/x`,
];

// Characters a link can carry once the router decodes it.
const ENCODED = [
    `${ID}<b>`,
    `${ID}"`,
    `${ID}'`,
    `${ID}%3C`,
    `${ID}%2F`,
    `${ID}%00`,
    `${ID}\u0000`,
    `${ID}&x=1`,
    `${ID}?x=1`,
    `${ID}#x`,
    '%33f2b8c1e-9a4d-4e6f-b7c2-1d0e5a9f8b34', // a percent-encoded digit
    `${ID.slice(0, 8)}‐${ID.slice(9)}`, // a Unicode hyphen
];

describe('isWrappedProfileId', () => {
    it('accepts a profile id in the form share links use', () => {
        expect(isWrappedProfileId(ID)).toBe(true);
        expect(isWrappedProfileId('00000000-0000-0000-0000-000000000000')).toBe(true);
    });

    it.each(MALFORMED)('rejects malformed id %j', (value) => {
        expect(isWrappedProfileId(value)).toBe(false);
    });

    it.each(ENCODED)('rejects id with extra characters %j', (value) => {
        expect(isWrappedProfileId(value)).toBe(false);
    });

    it('rejects values that are not strings', () => {
        expect(isWrappedProfileId(undefined)).toBe(false);
        expect(isWrappedProfileId(null)).toBe(false);
        expect(isWrappedProfileId(123)).toBe(false);
    });
});

async function renderPage(profileId: string) {
    const container = await AstroContainer.create();
    return container.renderToResponse(ProfilePage, {
        params: { profileId },
        request: new Request(`https://www.getcebby.com/wrapped/profile/${encodeURIComponent(profileId)}`),
    });
}

describe('/wrapped/profile/[profileId]', () => {
    it('renders the page for a valid id and hands the id to the script as-is', async () => {
        const response = await renderPage(ID);
        expect(response.status).toBe(200);
        const html = await response.text();
        expect(html).toContain(`const profileId = "${ID}";`);
    });

    it.each([...MALFORMED, ...ENCODED])('answers 404 for %j', async (value) => {
        const response = await renderPage(value);
        expect(response.status).toBe(404);
        expect(await response.text()).toBe('');
    });
});
