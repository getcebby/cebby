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

function page(preview: string, body: string, footer: string): string {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
</head>
<body style="margin:0;padding:0;background:#f6f8fd;color:#12183d;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:28px 20px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px"><tr><td style="overflow-wrap:anywhere">
<p style="margin:0 0 24px;font-size:20px;font-weight:800;color:#7e22ce">cebby</p>
${body}
<div style="margin-top:32px;padding-top:20px;border-top:1px solid #d6dbea;font-size:14px;color:#4d5678">
${footer}
</div>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

const H1 = 'margin:0 0 12px;font-size:26px;line-height:1.15;font-weight:800;letter-spacing:-0.02em';
const BUTTON = 'display:inline-block;padding:13px 24px;border-radius:999px;background:#7e22ce;color:#ffffff;font-weight:700;text-decoration:none';
const LINK = 'color:#7e22ce;font-weight:700';

export function confirmationEmail(input: { token: string; topics: string[]; lastMinute: boolean; siteUrl: string }): Content {
    // After the #, so the token never reaches a server log or an analytics page view.
    const url = `${input.siteUrl}/alerts/confirm#${input.token}`;
    const topics = list(input.topics);
    const late = input.lastMinute
        ? ' You also asked for a last-minute email, two a week at most, when an event is less than three days away.'
        : '';
    return {
        subject: 'Confirm your weekly Cebu tech events email',
        html: page(
            'One tap, and the first one comes on a Monday.',
            `<h1 style="${H1}">Confirm your email</h1>
<p style="margin:0 0 20px">You asked for one email a week with new Cebu tech events about ${escapeHtml(topics)}. It comes on Mondays at 9:00 AM, and only when there is something new.${late}</p>
<p style="margin:0 0 20px"><a href="${escapeHtml(url)}" style="${BUTTON}">Confirm my email</a></p>
<p style="margin:0;color:#4d5678">The link works for 48 hours.</p>`,
            `<p style="margin:0">Didn't ask for this? Ignore it, and you won't get the weekly email.</p>`,
        ),
        text: `Confirm your email

You asked for one email a week with new Cebu tech events about ${topics}. It comes on Mondays at 9:00 AM, and only when there is something new.${late}

Confirm here (the link works for 48 hours):
${url}

Didn't ask for this? Ignore it, and you won't get the weekly email.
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
        topics: event.topics.join(', ') || 'No topic yet',
        source: SOURCES[event.source] ?? 'the source',
        sourceUrl: event.source_url,
    }));
    const count = input.lastMinute
        ? events.length === 1 ? 'An event coming up soon' : `${events.length} events coming up soon`
        : events.length === 1 ? '1 new Cebu tech event' : `${events.length} new Cebu tech events`;
    const subject = events.length > 1
        ? `${count}, starting with ${events[0].name}`
        : `${input.lastMinute ? 'Coming up soon' : 'New'}: ${events[0].name}`;
    const intro = input.lastMinute
        ? `${events.length === 1 ? 'It starts' : 'They start'} in the next three days. Times are in Philippine time (PHT).`
        : 'In the topics you follow. Times are in Philippine time (PHT).';
    const why = input.lastMinute
        ? 'You get this because you asked for last-minute events at getcebby.com. We send two a week at most.'
        : 'You get this because you signed up at getcebby.com.';
    const change = input.lastMinute ? 'Change topics or stop last-minute emails' : 'Change topics';

    const rows = events.map((e) => `<div style="padding:18px 0;border-top:1px solid #d6dbea">
<p style="margin:0 0 4px;font-size:14px;font-weight:700;color:#4d5678">${escapeHtml(e.when)}</p>
<h2 style="margin:0 0 4px;font-size:19px;line-height:1.25"><a href="${escapeHtml(e.url)}" style="color:#12183d;text-decoration:none">${escapeHtml(e.name)}</a></h2>
<p style="margin:0;color:#4d5678">${escapeHtml(e.place)}${e.hosts ? `<br>By ${escapeHtml(e.hosts)}` : ''}</p>
<p style="margin:8px 0 0;font-size:14px;color:#4d5678">${escapeHtml(e.topics)} · via ${escapeHtml(e.source)}</p>
<p style="margin:8px 0 0"><a href="${escapeHtml(e.url)}" style="${LINK}">See details</a> &nbsp; <a href="${escapeHtml(e.sourceUrl)}" style="${LINK}">Open on ${escapeHtml(e.source)}</a></p>
</div>`).join('\n');

    return {
        // Long titles get cut by the mail app anyway; this keeps the header within one line.
        subject: subject.length > 120 ? `${subject.slice(0, 119)}…` : subject,
        html: page(
            events.map((e) => e.name).join(', ').slice(0, 140),
            `<h1 style="${H1}">${count}</h1>
<p style="margin:0 0 20px;color:#4d5678">${intro}</p>
${rows}
<p style="margin:24px 0 0"><a href="${escapeHtml(siteUrl)}/events" style="${BUTTON}">See all events</a></p>`,
            `<p style="margin:0 0 8px">${why} Details can change, so check the host's page before you go.</p>
<p style="margin:0"><a href="${escapeHtml(manage)}" style="${LINK}">${change}</a> &nbsp; <a href="${escapeHtml(unsubscribe)}" style="${LINK}">Unsubscribe</a></p>`,
        ),
        text: `${count}
${intro}

${events.map((e) => [
            e.name, e.when, e.place, e.hosts && `By ${e.hosts}`, `${e.topics}, via ${e.source}`,
            `Details: ${e.url}`, `Source: ${e.sourceUrl}`,
        ].filter(Boolean).join('\n')).join('\n\n')}

See all events: ${siteUrl}/events

${why} Details can change, so check the host's page before you go.
${change}: ${manage}
Unsubscribe: ${unsubscribe}
`,
    };
}
