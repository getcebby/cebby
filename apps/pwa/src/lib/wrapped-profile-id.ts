// A Wrapped share link is /wrapped/profile/<profiles.id>. profiles.id is a uuid
// (see 20260429000000_v2_initial_schema.sql), and 2025.astro builds the link from
// the id the API returns, which Postgres writes in lowercase 8-4-4-4-12 form.
const PROFILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True when `value` is a profile id as it appears in a share link. */
export function isWrappedProfileId(value: unknown): value is string {
    return typeof value === 'string' && PROFILE_ID.test(value);
}
