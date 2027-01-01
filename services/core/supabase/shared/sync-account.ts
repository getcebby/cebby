// Which account a retrieve-and-sync-* request runs for. The request body only
// names it: pg_cron posts the whole accounts row, but its type, discovery_path,
// ingest_kind and details are read back from the database, never taken from the
// caller. The Eventbrite sync does the same (eventbrite/_shared/watched-organizer.ts).

export interface SyncAccountRow {
    account_id: string;
    type: string;
    is_active: boolean;
}

export type AccountRowLookup<T extends SyncAccountRow> = (accountId: string) => Promise<T | null>;

export type ResolvedSyncAccount<T> = { account: T } | { status: 400 | 404; error: string };

/** The active account of this type named by the body, as stored in the database. */
export async function resolveSyncAccount<T extends SyncAccountRow>(
    body: unknown,
    type: string,
    lookup: AccountRowLookup<T>,
): Promise<ResolvedSyncAccount<T>> {
    const accountId = body && typeof body === 'object' ? (body as { account_id?: unknown }).account_id : undefined;
    if (typeof accountId !== 'string' || !accountId) return { status: 400, error: 'account_id is required' };

    const row = await lookup(accountId);
    if (!row || row.type !== type || !row.is_active) {
        return { status: 404, error: `${accountId} is not an active ${type} account` };
    }
    return { account: row };
}
