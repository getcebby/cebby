// "Online event" is Meetup's placeholder venue.
const ONLINE_PLACE = /^\s*(online|https?:)|\b(zoom|google meet|microsoft teams|discord|webex)\b/i;

/** Whether the text in an event's place field means the internet, not somewhere to go. */
export function isOnlinePlace(place: string | null | undefined): boolean {
    return ONLINE_PLACE.test(place ?? '');
}

/**
 * Whether an event is online, from what its source says and the place it names.
 * Missing coordinates mean nothing here: Facebook often names a venue without them.
 */
export function eventFormat({ saysOnline, place }: {
    /** The source's own answer, when it gives one. */
    saysOnline?: boolean | null;
    place: string | null | undefined;
}): 'in_person' | 'online' {
    if (saysOnline === true || isOnlinePlace(place)) return 'online';
    return saysOnline === false || place?.trim() ? 'in_person' : 'online';
}
