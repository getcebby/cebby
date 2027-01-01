/** Turns the topics form into the rows to add and the rows to remove. */
export interface TopicRow {
    event_id: number;
    tag_id: number;
}

const key = (row: TopicRow) => `${row.event_id}:${row.tag_id}`;

/**
 * `shown` is every event the form listed, `picked` its ticked boxes ("eventId:tagId"), and `current`
 * the topics a person set before. Events that weren't on the form are left alone.
 */
export function topicChanges(shown: number[], picked: string[], current: TopicRow[]): { add: TopicRow[]; remove: TopicRow[] } {
    const onForm = new Set(shown);
    const wanted = new Map<string, TopicRow>();
    for (const value of picked) {
        const match = /^(\d+):(\d+)$/.exec(value);
        if (!match) continue;
        const row = { event_id: Number(match[1]), tag_id: Number(match[2]) };
        if (onForm.has(row.event_id)) wanted.set(key(row), row);
    }
    const had = new Set(current.map(key));
    return {
        add: [...wanted.values()].filter((row) => !had.has(key(row))),
        remove: current.filter((row) => onForm.has(row.event_id) && !wanted.has(key(row))),
    };
}
