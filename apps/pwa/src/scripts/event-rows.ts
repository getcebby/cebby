/** Builds EventRow.astro rows in the browser, from the page's own <template>. */
import { rowView, type RowEvent } from '../lib/event-row';
import { offLabel, UNLISTED } from '../lib/saved-events';

const template = () => document.querySelector<HTMLTemplateElement>('template[data-event-row]')!;

export function eventRow(event: RowEvent): HTMLElement {
    const view = rowView(event);
    const row = template().content.firstElementChild!.cloneNode(true) as HTMLAnchorElement;
    const at = (name: string) => row.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
    // An event Cebby no longer lists has no page to open.
    if (event.status !== UNLISTED) row.href = view.href;

    const date = at('date');
    if (view.date) {
        at('month').textContent = view.date.month;
        at('day').textContent = view.date.day;
        at('weekday').textContent = view.date.weekday;
    } else {
        date.hidden = true;
    }

    const cover = at('cover');
    if (view.cover) cover.querySelector('img')!.src = view.cover;
    else cover.remove();

    for (const key of ['name', 'when', 'where'] as const) {
        at(key).textContent = view[key];
        if (!view[key]) at(key).remove();
    }

    // The same look EventRow.astro gives a cancelled event.
    const off = offLabel(event);
    if (off) {
        row.classList.add('is-off');
        const when = row.querySelector<HTMLElement>('[data-part="when"]');
        when?.classList.add('is-live');
        if (when) when.textContent = off;
    }

    // Same names as the event page, so opening a row morphs. Layout.astro turns
    // them on only while the row is on screen.
    const names = { date: 'date', cover: 'cover', name: 'title', when: 'time', where: 'location' };
    for (const [part, slot] of Object.entries(names)) {
        const el = row.querySelector<HTMLElement>(`[data-part="${part}"]`);
        if (el) el.dataset.vtName = view.vt(slot);
    }
    return row;
}

/** Call after adding rows, so the new ones take part in page transitions. */
export const rowsAdded = () => (window as unknown as { __cebbyVTRescan?: () => void }).__cebbyVTRescan?.();
