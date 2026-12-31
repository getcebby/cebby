#!/usr/bin/env -S deno run --allow-net --allow-read --allow-env --no-config
/**
 * One-liner test: sync every active Meetup group NOW and report results per
 * group. Same requests the sync-meetup-accounts cron makes, just earlier.
 *
 * Usage:
 *   deno run --allow-net --allow-read --allow-env --no-config \
 *       services/meetup/scripts/test-fanout.ts [--wait=120] [--single=<account_id>]
 *
 * Flags:
 *   --wait=N         seconds to wait for each group (default 90)
 *   --single=<id>    sync just one group and print the whole response.
 *
 * Reads PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from apps/pwa/.env.
 */

import { createClient } from 'jsr:@supabase/supabase-js';

const waitFlag = Deno.args.find((a) => a.startsWith('--wait='));
const waitSec = waitFlag ? parseInt(waitFlag.split('=')[1], 10) : 90;
const singleFlag = Deno.args.find((a) => a.startsWith('--single='));
const singleAccount = singleFlag ? singleFlag.split('=')[1] : null;

// --- env loading from apps/pwa/.env ---

async function loadEnv(path: string): Promise<void> {
    try {
        const text = await Deno.readTextFile(path);
        for (const line of text.split('\n')) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const m = trimmed.match(/^([A-Z_][A-Z0-9_]*)=(.+)$/i);
            if (!m) continue;
            const [, key, value] = m;
            if (Deno.env.get(key)) continue;
            Deno.env.set(key, value.trim());
        }
    } catch (e) {
        console.warn(`[test-fanout] could not read .env at ${path}:`, e instanceof Error ? e.message : e);
    }
}

const SCRIPT_DIR = new URL('.', import.meta.url).pathname;
await loadEnv(`${SCRIPT_DIR}../../../apps/pwa/.env`);

const SUPA_URL = Deno.env.get('PUBLIC_SUPABASE_URL');
const SUPA_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
if (!SUPA_URL || !SUPA_KEY) {
    console.error('[test-fanout] missing PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in apps/pwa/.env');
    Deno.exit(1);
}
const supabase = createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: false } });
const FN_URL = `${SUPA_URL}/functions/v1/retrieve-and-sync-to-db-meetup-events`;

// The import functions also want app_secrets.internal_fn_key in this header
// (core/supabase/shared/internal-call.ts). Null until migration 20261224037000 has run.
const { data: keyRow, error: keyErr } = await supabase
    .from('app_secrets')
    .select('value')
    .eq('name', 'internal_fn_key')
    .maybeSingle();
if (keyErr) {
    console.error(`Could not read app_secrets.internal_fn_key: ${keyErr.message}`);
    Deno.exit(1);
}
const internalKeyHeader: Record<string, string> = keyRow
    ? { 'x-cebby-internal-key': (keyRow as { value: string }).value }
    : {};

// --- single-account direct invoke ---

async function invokeSingle(accountId: string): Promise<void> {
    const { data: account, error } = await supabase
        .from('accounts')
        .select('*')
        .eq('account_id', accountId)
        .eq('type', 'meetup')
        .maybeSingle();
    if (error || !account) {
        console.error(`[test-fanout] meetup account "${accountId}" not found`);
        Deno.exit(1);
    }
    console.log(`[test-fanout] invoking ${FN_URL} with account=${accountId}…`);
    const t0 = Date.now();
    const res = await fetch(FN_URL, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${SUPA_KEY}`,
            'Content-Type': 'application/json',
            ...internalKeyHeader,
        },
        body: JSON.stringify(account),
    });
    const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
    const body = await res.text();
    console.log(`[test-fanout] HTTP ${res.status} in ${elapsed}s`);
    console.log(body);
}

// --- every active group ---

// The cron's own fan-out (private.fan_out_account_syncs) isn't callable through
// the API, so this makes the same request per group from here.
async function syncAll(): Promise<void> {
    const { data: accounts, error } = await supabase
        .from('accounts')
        .select('*')
        .eq('type', 'meetup')
        .eq('is_active', true);
    if (error) {
        console.error(`[test-fanout] could not list the groups: ${error.message}`);
        Deno.exit(1);
    }
    console.log(`[test-fanout] calling ${FN_URL} for ${accounts.length} group(s), up to ${waitSec}s each…\n`);

    let ok = 0;
    let totalIngested = 0;
    await Promise.all(accounts.map(async (account) => {
        const id = String(account.account_id);
        try {
            const res = await fetch(FN_URL, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${SUPA_KEY}`, 'Content-Type': 'application/json', ...internalKeyHeader },
                body: JSON.stringify(account),
                signal: AbortSignal.timeout(waitSec * 1000),
            });
            const ingested = (await res.json().catch(() => null))?.ingested;
            if (res.ok) {
                ok++;
                totalIngested += ingested ?? 0;
            }
            console.log(`  ${res.ok ? '✓' : '✗'} ${id.padEnd(55)} HTTP ${res.status}  ingested=${ingested ?? '?'}`);
        } catch (e) {
            console.log(`  ✗ ${id.padEnd(55)} ${e instanceof Error ? e.message : e}`);
        }
    }));

    console.log('');
    console.log('[test-fanout] summary');
    console.log(`  successful (2xx):      ${ok}/${accounts.length}`);
    console.log(`  total events ingested: ${totalIngested}`);
    if (ok > 0 && totalIngested === 0) {
        console.log('');
        console.log('  No events is normal when no group has upcoming ones. To verify, open a');
        console.log('  group page (e.g. https://www.meetup.com/pizzapy-ph/events/) and check.');
    }
}

// --- main ---

if (singleAccount) {
    await invokeSingle(singleAccount);
} else {
    await syncAll();
}
