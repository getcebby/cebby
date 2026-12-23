import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const page = readFileSync(new URL('../src/pages/auth/callback.astro', import.meta.url), 'utf8');
const script = page.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)![1];

/** Runs the page's own script against a stand-in document and returns what it wrote. */
function open(search: string, handleCallback = () => Promise.resolve()) {
    const element = () => ({ textContent: '', hidden: true });
    const elements: Record<string, ReturnType<typeof element>> = {};
    const document = {
        title: '',
        currentScript: null,
        body: { innerHTML: '' },
        getElementById: (id: string) => (elements[id] ??= element()),
    };
    const window = {
        location: { search, protocol: 'https:', host: 'www.getcebby.com', href: '' },
        authClient: { handleCallback: vi.fn(handleCallback) },
    };
    const quiet = { log() {}, error() {} };
    new Function('window', 'document', 'console', script)(window, document, quiet);
    return { document, elements, handleCallback: window.authClient.handleCallback };
}

describe('/auth/callback', () => {
    it('never writes text from its address into the page', () => {
        const attack = '<img src=x onerror="alert(1)">';
        const { document, elements } = open(`?${new URLSearchParams({ error: attack, error_description: attack })}`);
        const written =
            document.body.innerHTML +
            document.title +
            Object.values(elements)
                .map((el) => el.textContent)
                .join();
        expect(written).not.toContain('onerror');
    });

    it('finishes the sign-in when the address has a code and a state', () => {
        const { handleCallback, elements } = open('?code=abc&state=def');
        expect(handleCallback).toHaveBeenCalledOnce();
        expect(elements).toEqual({});
    });

    it('does not start a sign-in without them', () => {
        const { handleCallback, elements } = open('');
        expect(handleCallback).not.toHaveBeenCalled();
        expect(elements['callback-title'].textContent).toBe('Nothing to sign in to');
    });

    it('says so when the sign-in expired', async () => {
        const { elements } = open('?code=abc&state=def', () => Promise.reject(new Error('Sign-in session not found.')));
        await vi.waitFor(() => expect(elements['callback-text']?.textContent).toContain('expired'));
    });
});
