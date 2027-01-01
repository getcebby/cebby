/** The emails: "confirm your address", the weekly digest and the last-minute one, each as HTML and plain text. */

export interface DigestEvent {
    id: number;
    name: string;
    slug: string | null;
    start_time: string;
    end_time: string | null;
    format: 'in_person' | 'online' | 'hybrid';
    source: string;
    source_url: string;
    place: string | null;
    hosts: string[];
    topics: string[];
}

export interface Content {
    subject: string;
    html: string;
    text: string;
}

const ZONE = 'Asia/Manila';
const day = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric' });
const dayWithYear = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
});
const clock = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' });
const year = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, year: 'numeric' });

const SOURCES: Record<string, string> = {
    luma: 'Luma', facebook: 'Facebook', meetup: 'Meetup', eventbrite: 'Eventbrite', website: "the host's website",
};

/** "Sat, Jan 9, 6:00 PM to 9:00 PM", in Manila time. The year shows when it isn't this one. */
export function whenLine(start: string, end: string | null, weekStart: string): string {
    const from = new Date(start);
    const to = end ? new Date(end) : null;
    const dayOf = (date: Date) => (year.format(date) === weekStart.slice(0, 4) ? day : dayWithYear).format(date);
    // Intl puts a narrow space before AM and PM, which some mail apps show as a box.
    const timeOf = (date: Date) => clock.format(date).replace(/\u202f/g, ' ');
    const line = `${dayOf(from)}, ${timeOf(from)}`;
    if (!to || to <= from) return line;
    return dayOf(to) === dayOf(from) ? `${line} to ${timeOf(to)}` : `${line} to ${dayOf(to)}, ${timeOf(to)}`;
}

export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** One line, so a title from a scraped page can't add lines to a subject or the plain text. */
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

function list(names: string[]): string {
    if (names.length < 3) return names.join(' and ');
    return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * Cebby's look: Cebu's sky on top, the text on plain ground, the sea below. The pictures are
 * apps/pwa/public/email/*.jpg, drawn from the site's own sky. A mail app that blocks them shows
 * "cebby" in white on the sky's colour, and nothing else in the email is a picture.
 */
const SKIES = {
    morning: { file: 'cebu-morning.jpg', colour: '#1159ab' },
    dusk: { file: 'cebu-dusk.jpg', colour: '#3b2a7a' },
};

function page(input: { siteUrl: string; sky: keyof typeof SKIES; preview: string; body: string; footer: string }): string {
    const sky = SKIES[input.sky];
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
</head>
<body style="margin:0;padding:0;background:#f6f8fd;color:#12183d;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(input.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
<tr><td bgcolor="${sky.colour}" style="background:${sky.colour}"><img src="${escapeHtml(input.siteUrl)}/email/${sky.file}" width="600" alt="cebby" style="display:block;width:100%;height:auto;border:0;color:#ffffff;font-size:34px;line-height:2.4;font-weight:800;text-align:center"></td></tr>
<tr><td style="padding:32px 24px 36px;overflow-wrap:anywhere">
${input.body}
</td></tr>
<tr><td bgcolor="#12123a" style="padding:24px;background:#12123a;color:#d5d8ec;font-size:14px">
${input.footer}
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

const H1 = 'margin:0 0 14px;font-size:30px;line-height:1.15;font-weight:800;letter-spacing:-0.02em';
/** In the event emails the names are the headline, so the count above them is only a label. */
const COUNT = 'margin:0;font-size:16px;line-height:1.4;font-weight:600;color:#4d5678';
const NAME = 'color:#12183d;text-decoration:underline;text-decoration-color:#7e22ce;text-decoration-thickness:2px;text-underline-offset:5px';
const BUTTON = 'display:inline-block;padding:13px 24px;border-radius:999px;background:#7e22ce;color:#ffffff;font-weight:700;text-decoration:none';
/** For the links on the sea. Quiet, so the button is what stands out. */
const QUIET = 'color:#ffffff';

export function confirmationEmail(input: { token: string; topics: string[]; allEvents: boolean; lastMinute: boolean; siteUrl: string }): Content {
    // After the #, so the token never reaches a server log or an analytics page view.
    const url = `${input.siteUrl}/alerts/confirm#${input.token}`;
    const about = input.allEvents ? 'new Cebu tech events on every topic, each checked by us first' : `new Cebu tech events about ${list(input.topics)}`;
    const late = input.lastMinute
        ? ' You also asked for a last-minute email, two a week at most, when an event is less than three days away.'
        : '';
    return {
        subject: 'Confirm your weekly Cebu tech events email',
        html: page({
            siteUrl: input.siteUrl,
            sky: 'morning',
            preview: 'One tap, and the first one comes on a Monday.',
            body: `<h1 style="${H1}">Confirm your email</h1>
<p style="margin:0 0 24px;font-size:17px">You asked for one email a week with <strong>${escapeHtml(about)}</strong>.</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(url)}" style="${BUTTON}">Confirm my email</a></p>
<p style="margin:0;font-size:14px;color:#4d5678">The link works for 48 hours. The email comes on Mondays at 9:00 AM, and only when there is something new.${late}</p>`,
            footer: `<p style="margin:0 0 8px">Didn't ask for this? Ignore it, and nothing changes.</p>
<p style="margin:0"><a href="${escapeHtml(input.siteUrl)}/privacy#weekly-email" style="${QUIET}">How we handle your address</a></p>`,
        }),
        text: `Confirm your email

You asked for one email a week with ${about}. It comes on Mondays at 9:00 AM, and only when there is something new.${late}

Confirm here (the link works for 48 hours):
${url}

Didn't ask for this? Ignore it, and nothing changes.
How we handle your address: ${input.siteUrl}/privacy#weekly-email
`,
    };
}

export function digestEmail(input: {
    events: DigestEvent[];
    lastMinute?: boolean;
    /** The Monday, or the day of a last-minute email. */
    weekStart: string;
    manageToken: string;
    unsubscribeToken: string;
    siteUrl: string;
}): Content {
    const { siteUrl } = input;
    const manage = `${siteUrl}/alerts/manage#${input.manageToken}`;
    const unsubscribe = `${siteUrl}/alerts/unsubscribe#${input.unsubscribeToken}`;
    const events = input.events.map((event) => ({
        name: oneLine(event.name),
        url: `${siteUrl}/events/${encodeURIComponent(event.slug || String(event.id))}`,
        when: whenLine(event.start_time, event.end_time, input.weekStart),
        place: event.format === 'online' ? 'Online' : event.place ? oneLine(event.place) : 'Place not announced',
        hosts: list(event.hosts.map(oneLine)),
        topics: event.topics.join(', ') || (input.lastMinute ? 'No topic yet' : ''),
        source: SOURCES[event.source] ?? 'the source',
    }));
    const count = input.lastMinute
        ? events.length === 1 ? 'An event coming up soon' : `${events.length} events coming up soon`
        : events.length === 1 ? '1 new Cebu tech event' : `${events.length} new Cebu tech events`;
    const subject = events.length > 1
        ? `${count}, starting with ${events[0].name}`
        : `${input.lastMinute ? 'Coming up soon' : 'New'}: ${events[0].name}`;
    const intro = input.lastMinute
        ? `${events.length === 1 ? 'It starts' : 'They start'} in the next three days. Times are in Philippine time (PHT).`
        : 'Times are in Philippine time (PHT).';
    const why = input.lastMinute
        ? 'You get this because you asked for last-minute events at getcebby.com. We send two a week at most.'
        : 'You get this because you signed up at getcebby.com.';

    // One step down at a time: the name, when, where, then the small print.
    const rows = events.map((e) => `<div style="padding:26px 0;border-top:1px solid #d6dbea">
<h2 style="margin:0 0 12px;font-size:25px;line-height:1.3;font-weight:800;letter-spacing:-0.02em"><a href="${escapeHtml(e.url)}" style="${NAME}">${escapeHtml(e.name)}</a></h2>
<p style="margin:0 0 2px;font-size:17px;font-weight:600">${escapeHtml(e.when)}</p>
<p style="margin:0 0 10px;font-size:16px">${escapeHtml(e.place)}</p>
<p style="margin:0;font-size:13px;color:#4d5678">${escapeHtml([e.hosts && `By ${e.hosts}`, e.topics, `via\u00a0${e.source}`].filter(Boolean).join(' · '))}</p>
</div>`).join('\n');

    return {
        // Long titles get cut by the mail app anyway; this keeps the header within one line.
        subject: subject.length > 120 ? `${subject.slice(0, 119)}…` : subject,
        html: page({
            siteUrl,
            sky: input.lastMinute ? 'dusk' : 'morning',
            preview: events.map((e) => e.name).join(', ').slice(0, 140),
            body: `<h1 style="${COUNT}">${count}</h1>
<p style="margin:2px 0 22px;font-size:13px;color:#4d5678">${intro}</p>
${rows}
<p style="margin:6px 0 0"><a href="${escapeHtml(siteUrl)}/events" style="${BUTTON}">See all events</a></p>`,
            footer: `<p style="margin:0 0 8px">${why} Details can change, so check the host's page before you go.</p>
<p style="margin:0"><a href="${escapeHtml(manage)}" style="${QUIET}">Change what you get</a> &nbsp; <a href="${escapeHtml(unsubscribe)}" style="${QUIET}">Unsubscribe</a></p>`,
        }),
        text: `${count}
${intro}

${events.map((e) => [
            e.name, e.when, e.place, e.hosts && `By ${e.hosts}`, `${e.topics ? `${e.topics}, ` : ''}via ${e.source}`, e.url,
        ].filter(Boolean).join('\n')).join('\n\n')}

See all events: ${siteUrl}/events

${why} Details can change, so check the host's page before you go.
Change what you get: ${manage}
Unsubscribe: ${unsubscribe}
`,
    };
}
