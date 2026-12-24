/** Resend's webhook: checks it is really from them (Svix signatures), and says what it means for us. */

export type Report = { kind: 'delivered' | 'bounce' | 'complaint' | 'failed'; ref: string; providerId: string | null };

const TOLERANCE_SECONDS = 5 * 60;
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function bytes(base64: string): Uint8Array<ArrayBuffer> {
    return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

export async function isFromResend(headers: Headers, body: string, secret: string, now = Date.now()): Promise<boolean> {
    const id = headers.get('svix-id');
    const timestamp = headers.get('svix-timestamp');
    const signatures = headers.get('svix-signature');
    if (!id || !timestamp || !signatures || !secret) return false;
    const age = Math.abs(now / 1000 - Number(timestamp));
    if (!(age <= TOLERANCE_SECONDS)) return false;

    try {
        const key = await crypto.subtle.importKey(
            'raw',
            bytes(secret.replace(/^whsec_/, '')),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['verify'],
        );
        const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
        for (const part of signatures.split(' ')) {
            const [version, signature] = part.split(',');
            // verify() compares in constant time.
            if (version === 'v1' && signature && (await crypto.subtle.verify('HMAC', key, bytes(signature), signed))) {
                return true;
            }
        }
    } catch {
        // Not base64: not theirs.
    }
    return false;
}

/** Null for anything that isn't about one of our emails, or changes nothing (opens, a soft bounce). */
export function readReport(event: any): Report | null {
    const ref = event?.data?.tags?.event_alert;
    if (typeof ref !== 'string' || !UUID.test(ref)) return null;
    const providerId = typeof event.data.email_id === 'string' ? event.data.email_id : null;
    switch (event.type) {
        case 'email.delivered':
            return { kind: 'delivered', ref, providerId };
        case 'email.complained':
            return { kind: 'complaint', ref, providerId };
        case 'email.suppressed':
            return { kind: 'bounce', ref, providerId };
        case 'email.bounced':
            // A full mailbox may work next week. An address that doesn't exist won't.
            return event.data.bounce?.type === 'Permanent' ? { kind: 'bounce', ref, providerId } : null;
        case 'email.failed':
            return { kind: 'failed', ref, providerId };
        default:
            return null;
    }
}
