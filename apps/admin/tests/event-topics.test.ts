import { describe, expect, it } from 'vitest';
import { approvalChanges, topicChanges } from '../src/lib/event-topics';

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
    it('approves what was ticked, takes back what was unticked, and leaves the rest', () => {
        expect(approvalChanges([1, 2, 3], ['2', '3'], [], [1, 3, 8])).toEqual({ add: [2], remove: [1] });
    });
    it('approves nothing the form did not show', () => {
        expect(approvalChanges([1], ['9', 'x', ''], [], [])).toEqual({ add: [], remove: [] });
    });
    it('drops the approval of an event that has a topic', () => {
        expect(approvalChanges([1, 2], ['1', '2'], ['1:5', '2:5'], [1])).toEqual({ add: [], remove: [1] });
    });
});
