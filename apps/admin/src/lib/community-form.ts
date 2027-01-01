export interface CommunityFields {
    name: string;
    description: string | null;
    topics: string[];
    link: string | null;
    account_prefixes: string[];
}

const list = (value: string, separator: RegExp) => [
    ...new Set(
        value
            .split(separator)
            .map((item) => item.trim())
            .filter(Boolean),
    ),
];

/** Reads the form on /communities. Returns a message when something in it is wrong. */
export function readCommunityForm(form: FormData): { 
    fields: CommunityFields;
    accountIds: string[];
    removedIds: string[];
} | string {
    const text = (name: string) => form.get(name)?.toString().trim() ?? '';

    const name = text('name');
    if (!name) return 'Name is required';
    const link = text('link') || null;
    if (link && !(URL.canParse(link) && /^https?:\/\/\S+$/.test(link))) return 'The link must start with https://';

    const accountIds = list(text('account_ids'), /[\s,]+/);
    return {
        fields: {
            name,
            description: text('description') || null,
            topics: list(text('topics'), /,/),
            link,
            account_prefixes: list(text('account_prefixes'), /[\s,]+/),
        },
        accountIds,
        // Only what the form showed and the operator took out, never an account the page didn't know about.
        removedIds: list(text('shown_account_ids'), /\s+/).filter((id) => !accountIds.includes(id)),
    };
}

export const isCommunityId = (id: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);
