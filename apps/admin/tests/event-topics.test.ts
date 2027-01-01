import { describe, expect, it } from 'vitest';
import { type Approval, approvalChanges, type ApprovalForm, emailState, topicChanges } from '../src/lib/event-topics';

describe('topicChanges', () => {
    it('adds what was ticked, removes what was unticked, and leaves the rest', () => {
        const current = [{ event_id: 1, tag_id: 5 }, { event_id: 1, tag_id: 6 }];
        expect(topicChanges([1, 2], ['1:5', '2:7'], current)).toEqual({
            add: [{ event_id: 2, tag_id: 7 }],
            remove: [{ event_id: 1, tag_id: 6 }],
        });
    });
    it('never touches an event the form did not show', () => {
        expect(topicChanges([1], ['9:5'], [{ event_id: 8, tag_id: 5 }])).toEqual({ add: [], remove: [] });
    });
    it('ignores anything that is not a pair of ids', () => {
        expect(topicChanges([1], ['1', 'x:y', '1:5:6', '1:5'], []).add).toEqual([{ event_id: 1, tag_id: 5 }]);
    });
});

describe('approvalChanges', () => {
    const on = (event_id: number, title = `Event ${event_id}`) => ({ event_id, title });
    const bare = (event_id: number, title?: string): Approval => ({ ...on(event_id, title), without_topic: true });
    const tagged = (event_id: number, title?: string): Approval => ({ ...on(event_id, title), without_topic: false });
    const save = (form: Partial<ApprovalForm>, hadTopic: number[] = [], current: Approval[] = []) =>
        approvalChanges({ shown: [], picked: [], withoutTopic: [], newTitle: [], outdated: [], ...form }, hadTopic, current);

    it('approves what was ticked, takes back what was unticked, and leaves the rest', () => {
        expect(save({ shown: [on(1), on(2), on(3)], withoutTopic: ['2', '3'] }, [], [bare(1), bare(3), bare(8)]))
            .toEqual({ add: [bare(2)], remove: [1] });
    });
    it('approves nothing the form did not show', () => {
        expect(save({ shown: [on(1)], withoutTopic: ['9', 'x', ''], newTitle: ['9'] })).toEqual({ add: [], remove: [] });
    });
    it('approves the title on the form with the first topics, in place of an approval without one', () => {
        expect(save({ shown: [on(1), on(2, 'New')], picked: ['1:5', '2:5'], withoutTopic: ['2'] }, [], [bare(2, 'Old')]))
            .toEqual({ add: [tagged(1), tagged(2, 'New')], remove: [] });
    });
    it('does not approve a changed title just because the topics were saved again', () => {
        expect(save({ shown: [on(1, 'New'), on(2)], picked: ['1:5', '1:6', '2:5'] }, [1, 2], [tagged(1, 'Old')])).toEqual({ add: [], remove: [] });
    });
    it('approves it with one tick, and keeps the topics', () => {
        expect(save({ shown: [on(1, 'New')], picked: ['1:5'], newTitle: ['1'] }, [1], [tagged(1, 'Old')]))
            .toEqual({ add: [tagged(1, 'New')], remove: [] });
    });
    it('leaves nothing approved when the topics go', () => {
        expect(save({ shown: [on(1), on(2)], newTitle: ['2'] }, [1, 2], [tagged(1), tagged(2, 'Old')])).toEqual({ add: [], remove: [1, 2] });
        expect(save({ shown: [on(1)], withoutTopic: ['1'] }, [1], [tagged(1)])).toEqual({ add: [bare(1)], remove: [] });
    });
    it('approves a changed title of an event without a topic, or keeps the old one so the page can say why it asks', () => {
        const form = { shown: [on(1, 'New')], outdated: ['1'] };
        expect(save({ ...form, withoutTopic: ['1'] }, [], [bare(1, 'Old')])).toEqual({ add: [bare(1, 'New')], remove: [] });
        expect(save(form, [], [bare(1, 'Old')])).toEqual({ add: [], remove: [] });
    });
    it('sees no change in spaces, and approves no empty title', () => {
        expect(save({ shown: [on(1, ' Event\r\n 1 '), on(2, ' ')], withoutTopic: ['1', '2'] }, [], [bare(1)])).toEqual({ add: [], remove: [] });
    });
});

describe('emailState', () => {
    const approval = (title_changed: boolean, without_topic: boolean) => ({ title_changed, without_topic });

    it('needs an approved title, with topics or without', () => {
        expect([emailState(true, approval(false, false)), emailState(false, approval(false, true))]).toEqual(['ok', 'ok']);
        expect([emailState(true, approval(true, false)), emailState(false, approval(true, true))]).toEqual(['changed', 'changed']);
        expect(emailState(true, null)).toBe('unapproved');
    });
    it('does not take the title of an event that lost its topics for an approval without one', () => {
        expect([emailState(false, approval(false, false)), emailState(false, null)]).toEqual(['none', 'none']);
    });
});
