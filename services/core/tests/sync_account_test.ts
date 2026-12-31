import { describe, it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import { resolveSyncAccount, type SyncAccountRow } from '../supabase/shared/sync-account.ts';

type Row = SyncAccountRow & { discovery_path: string | null };

const stored: Row = { account_id: 'awsugcebu', type: 'luma', is_active: true, discovery_path: 'awsugcebu' };
const lookup = (row: Row | null) => async (_id: string) => row;

describe('resolveSyncAccount', () => {
    it('uses the stored row, not the fields in the body', async () => {
        const body = { account_id: 'awsugcebu', type: 'luma', is_active: true, discovery_path: 'somewhere-else' };
        const resolved = await resolveSyncAccount(body, 'luma', lookup(stored));
        expect(resolved).toEqual({ account: stored });
    });

    it('needs an account id', async () => {
        for (const body of [null, 'x', {}, { account_id: 7 }, { account_id: '' }]) {
            expect(await resolveSyncAccount(body, 'luma', lookup(stored))).toEqual({
                status: 400,
                error: 'account_id is required',
            });
        }
    });

    it('turns away unknown, inactive and other-platform accounts', async () => {
        const body = { account_id: 'awsugcebu' };
        expect(await resolveSyncAccount(body, 'luma', lookup(null))).toMatchObject({ status: 404 });
        expect(await resolveSyncAccount(body, 'luma', lookup({ ...stored, is_active: false }))).toMatchObject({
            status: 404,
        });
        expect(await resolveSyncAccount(body, 'facebook', lookup(stored))).toMatchObject({ status: 404 });
    });

    it('lets a database error through to the caller', async () => {
        await expect(
            resolveSyncAccount({ account_id: 'x' }, 'luma', () => Promise.reject(new Error('db down'))),
        ).rejects.toThrow('db down');
    });
});
