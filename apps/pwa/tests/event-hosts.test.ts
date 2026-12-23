import { describe, expect, it } from 'vitest';
import { getOrganizers } from '../src/lib/event-attribution';
import type { EventFromDB } from '../src/types/database';

const host = (account: object) =>
    getOrganizers({
        organizers: [{ role: 'presenter', position: 0, accounts: { name: 'Host', ...account } }],
    } as unknown as EventFromDB)[0];

describe("a host's logo", () => {
    const peers = (...photos: (string | null)[]) => ({
        organizations: { accounts: photos.map((primary_photo) => ({ primary_photo })) },
    });

    it('is its own, before the one from its other accounts', () => {
        expect(host({ primary_photo: 'own.png', ...peers('other.png') }).primary_photo).toBe('own.png');
        expect(host({ primary_photo: null, ...peers(null, 'other.png') }).primary_photo).toBe('other.png');
    });

    it("is missing when there is none, or only Luma's stock picture", () => {
        expect(host({ primary_photo: null }).primary_photo).toBeNull();
        expect(
            host({ primary_photo: 'https://cdn.lu.ma/avatars-default/community_avatar_21.png' }).primary_photo,
        ).toBeNull();
    });
});
