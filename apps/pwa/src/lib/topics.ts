/**
 * What to search for, taken from what Cebu's events are about lately.
 * A topic has to be on this list to show, so a one-off word in a title never does.
 */
const TOPICS: [label: string, inTitle: RegExp][] = [
    ['AI', /\b(AI|LLMs?|GPT|agentic)\b/i],
    ['AWS', /\bAWS\b/i],
    ['cloud', /\bclouds?\b/i],
    ['hackathon', /\bhackathons?\b/i],
    ['startup', /\bstart-?ups?\b/i],
    ['security', /\b(cyber)?security\b|\b(appsec|infosec|owasp)\b/i],
    ['Bitcoin', /\bbitcoin\b/i],
    ['web3', /\b(web3|blockchain|crypto)\b/i],
    ['game dev', /\bgame (dev\w*|jam)\b|\b(gamedev|godot|unity)\b/i],
    ['open source', /\bopen[- ]source\b/i],
    ['design', /\b(UI|UX|figma|design(ers?)?)\b/i],
    ['data', /\bdata\b/i],
    ['JavaScript', /\b(javascript|typescript|node\.?js)\b/i],
    ['Python', /\b(python|pycon|pyconf|django)\b/i],
    ['React', /\breact\b/i],
    ['Laravel', /\blaravel/i],
    ['Flutter', /\bflutter\b/i],
    ['WordPress', /\bwordpress/i],
    ['Notion', /\bnotion\b/i],
    ['robotics', /\brobot(s|ics)?\b/i],
    ['freelancing', /\bfreelanc/i],
    ['careers', /\b(careers?|job fair)\b/i],
];

/** Fills the list when there are few events, or none could be read. */
export const USUAL_TOPICS = ['AI', 'AWS', 'cloud', 'hackathon', 'startup', 'security'];

/** An event you can still go to counts as much as three that are over. */
const AHEAD = 3;

export function topicsOf(events: { name: string | null; start_time: string | null }[], now: number): string[] {
    // The same event is often listed by several hosts, and a series repeats its name.
    const titles = new Map<string, number>();
    for (const { name, start_time } of events) {
        if (!name || !start_time) continue;
        const title = name.trim().toLowerCase();
        const weight = Date.parse(start_time) > now ? AHEAD : 1;
        titles.set(title, Math.max(weight, titles.get(title) ?? 0));
    }
    const found = TOPICS.map(([label, inTitle]) => {
        let score = 0;
        for (const [title, weight] of titles) if (inTitle.test(title)) score += weight;
        return { label, score };
    })
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .map(({ label }) => label);
    return [...new Set([...found, ...USUAL_TOPICS])].slice(0, USUAL_TOPICS.length);
}
