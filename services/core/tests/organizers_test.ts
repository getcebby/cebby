import { describe, it } from 'jsr:@std/testing/bdd';
import { expect } from 'jsr:@std/expect';
import { organizersToWrite } from '../supabase/features/events/utils.ts';

const saved = [
    { account_id: 'primary', position: 0 },
    { account_id: 'partner', position: 1 },
];

describe('organizersToWrite', () => {
    it('keeps the saved primary host when only part of the list is known', () => {
        expect(organizersToWrite(saved, [{ account_id: 'partner' }], 'merge')).toEqual([]);
    });

    it('adds a new co-host after the saved ones', () => {
        expect(organizersToWrite(saved, [{ account_id: 'partner' }, { account_id: 'new' }], 'merge')).toEqual([
            { account_id: 'new', role: 'host', position: 2 },
        ]);
    });

    it('saves a partial list in order when the event has no organizers yet', () => {
        expect(organizersToWrite([], [{ account_id: 'partner' }, { account_id: 'new' }], 'merge')).toEqual([
            { account_id: 'partner', role: 'host', position: 0 },
            { account_id: 'new', role: 'host', position: 1 },
        ]);
    });

    it('uses the order of a complete list, and each organizer once', () => {
        const complete = [{ account_id: 'partner', role: 'presenter' }, { account_id: 'primary' }, { account_id: 'partner' }];
        expect(organizersToWrite(saved, complete, 'replace')).toEqual([
            { account_id: 'partner', role: 'presenter', position: 0 },
            { account_id: 'primary', role: 'host', position: 1 },
        ]);
    });
});
