import { describe, expect, it } from 'vitest';
import { isCommunityId, readCommunityForm } from '../src/lib/community-form';

const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
};

describe('the community form', () => {
    it('cleans up lists and leaves empty fields null', () => {
        expect(
            readCommunityForm(
                form({ name: ' PizzaPy ', topics: 'Web, AI and data,, Web', account_ids: '107\r\n pizzapy-ph\n\n107' }),
            ),
        ).toEqual({
            fields: {
                name: 'PizzaPy',
                description: null,
                topics: ['Web', 'AI and data'],
                link: null,
                account_prefixes: [],
            },
            accountIds: ['107', 'pizzapy-ph'],
            removedIds: [],
        });
    });

    it('removes only accounts that the form showed', () => {
        const parsed = readCommunityForm(form({ name: 'x', shown_account_ids: '1 2 3', account_ids: '3\n4' }));
        expect(parsed).toMatchObject({ accountIds: ['3', '4'], removedIds: ['1', '2'] });
    });

    it('says what is wrong', () => {
        expect(readCommunityForm(form({ name: ' ' }))).toBe('Name is required');
        for (const link of ['pizzapy.ph', 'javascript:alert(1)', 'https://a b'])
            expect(readCommunityForm(form({ name: 'x', link }))).toMatch(/https/);
    });

    it('only takes ids that are safe in an address', () => {
        expect(['pizzapy', 'web3-cebu'].every(isCommunityId)).toBe(true);
        expect(['', 'Pizza', 'a b', '-a', 'a--b'].some(isCommunityId)).toBe(false);
    });
});
