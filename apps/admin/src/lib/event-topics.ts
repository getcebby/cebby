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

/** A person's OK to email an event under this title. */
export interface Approval {
    event_id: number;
    title: string;
    /** It also holds while the event has no topic. */
    without_topic: boolean;
}

const visible = (title: string) => title.replace(/\s+/g, ' ').trim();

/**
 * Where an event stands: `ok` to email, `changed` (its title did, since it was approved), `unapproved`
 * (it has topics, but nobody approved a title), or `none` (no topic, and nobody said it is OK without).
 */
export function emailState(
    hasTopic: boolean,
    approval: { title_changed: boolean; without_topic: boolean } | null,
): 'ok' | 'changed' | 'unapproved' | 'none' {
    if (!hasTopic && !approval?.without_topic) return 'none';
    if (!approval) return 'unapproved';
    return approval.title_changed ? 'changed' : 'ok';
}

export interface ApprovalForm {
    /** Every event listed, with the title the form showed: that is what the person saw, even if an import changed it since. */
    shown: { event_id: number; title: string }[];
    /** The ticked topics, as in topicChanges. */
    picked: string[];
    /** Event ids ticked "OK to email without a topic". */
    withoutTopic: string[];
    /** Event ids ticked "OK to email with this title". */
    newTitle: string[];
    /** Event ids listed without a topic, as "title changed". */
    outdated: string[];
}

/**
 * The same for approvals. `hadTopic` is the events that had a topic before, `current` the approvals there are.
 *
 * Giving an event its first topics approves the title. After that only its own tick does, because every save
 * sends the topics of every event listed. An outdated approval that stays unticked is kept: it lets nothing
 * through, and the page needs it to say why it asks.
 */
export function approvalChanges(
    form: ApprovalForm,
    hadTopic: number[],
    current: Approval[],
): { add: Approval[]; remove: number[] } {
    const ids = form.shown.map((event) => event.event_id);
    const withTopic = new Set(topicChanges(ids, form.picked, []).add.map((row) => row.event_id));
    const had = new Map(current.map((row) => [row.event_id, row]));
    const add: Approval[] = [];
    const remove: number[] = [];
    for (const { event_id, title } of form.shown) {
        const id = String(event_id);
        const before = had.get(event_id);
        const topics = withTopic.has(event_id);
        const approve = topics ? form.newTitle.includes(id) || !hadTopic.includes(event_id) : form.withoutTopic.includes(id);
        if (approve && visible(title) !== '') {
            const same = before && visible(before.title) === visible(title) && before.without_topic === !topics;
            if (!same) add.push({ event_id, title: visible(title), without_topic: !topics });
        } else if (before && !topics && !(before.without_topic && form.outdated.includes(id))) {
            remove.push(event_id);
        }
    }
    return { add, remove };
}
