/** Turns the topics form into what to add and what to remove. */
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

export interface Approval {
    event_id: number;
    title: string;
}

const visible = (title: string) => title.replace(/\s+/g, ' ').trim();

/**
 * The same for the "OK to email without a topic" boxes. `shown` has each event's title as the form
 * showed it, because that is what the person approved, even if an import changed it since. `ticked` is the
 * ticked event ids, `outdated` those listed as "title changed", `picked` the ticked topics, and `current`
 * the approvals there are.
 *
 * An outdated approval that stays unticked is kept: it lets nothing through, and the page needs it to say
 * why it asks again. An event that has a topic needs no approval, so it loses it: taking the topic away
 * later must not leave an old approval behind.
 */
export function approvalChanges(
    shown: Approval[],
    ticked: string[],
    outdated: string[],
    picked: string[],
    current: Approval[],
): { add: Approval[]; remove: number[] } {
    const ids = shown.map((event) => event.event_id);
    const withTopic = new Set(topicChanges(ids, picked, []).add.map((row) => row.event_id));
    const wanted = shown.filter(({ event_id }) => ticked.includes(String(event_id)) && !withTopic.has(event_id));
    const had = new Map(current.map((row) => [row.event_id, visible(row.title)]));
    const keep = (id: number) =>
        wanted.some((event) => event.event_id === id) || (outdated.includes(String(id)) && !withTopic.has(id));
    return {
        add: wanted
            .map(({ event_id, title }) => ({ event_id, title: visible(title) }))
            .filter(({ event_id, title }) => title !== '' && had.get(event_id) !== title),
        remove: [...had.keys()].filter((id) => ids.includes(id) && !keep(id)),
    };
}
