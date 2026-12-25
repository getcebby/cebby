/** The sign-up form, and the pages the emails link to. */

type Answer = { state: string; email?: string; topics?: number[]; last_minute?: boolean; next_token?: string };

async function post(path: string, body: unknown): Promise<Answer> {
    try {
        const response = await fetch(`/api/alerts/${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        return (await response.json()) as Answer;
    } catch {
        return { state: 'error' };
    }
}

const TRY_AGAIN = "That didn't go through. Try again in a moment.";
const PICK_ONE = 'Pick at least one topic.';

const checked = (root: HTMLElement) =>
    [...root.querySelectorAll<HTMLInputElement>('input[name="topics"]:checked')].map((input) => Number(input.value));

const lastMinute = (root: HTMLElement) =>
    root.querySelector<HTMLInputElement>('input[name="last_minute"]')?.checked ?? false;

/** Runs an action with its button off, so a second tap can't send it twice. */
async function whileBusy(button: HTMLButtonElement, action: () => Promise<void>) {
    if (button.disabled) return;
    button.disabled = true;
    try {
        await action();
    } finally {
        button.disabled = false;
    }
}

const SIGNUP_PROBLEMS: Record<string, string> = {
    invalid: "That email address doesn't look right. Check it and try again.",
    slow_down: 'Too many tries from here. Wait an hour, then try again.',
    busy: "We can't take more sign-ups today. Try again tomorrow.",
    closed: "Sign-ups aren't open right now.",
};

for (const form of document.querySelectorAll<HTMLFormElement>('[data-alert-signup]')) {
    const status = form.querySelector<HTMLElement>('[data-alert-status]')!;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const topics = checked(form);
        if (topics.length === 0) {
            status.textContent = PICK_ONE;
            return;
        }
        status.textContent = '';
        void whileBusy(button, async () => {
            const data = new FormData(form);
            const { state } = await post('subscribe', {
                email: data.get('email'),
                website: data.get('website'),
                topics,
                lastMinute: lastMinute(form),
            });
            if (state !== 'ok') {
                status.textContent = SIGNUP_PROBLEMS[state] ?? TRY_AGAIN;
                return;
            }
            const done = form.parentElement!.querySelector<HTMLElement>('[data-alert-done]')!;
            form.hidden = true;
            done.hidden = false;
            done.focus();
        });
    });
}

const page = document.querySelector<HTMLElement>('[data-alert-page]');
if (page) {
    const purpose = page.dataset.alertPage!;
    // After the #, so it stays in the browser until we post it.
    let token = location.hash.slice(1);

    /** Shows the part of the page written for this state. */
    const show = (state: string) => {
        const parts = [...page.querySelectorAll<HTMLElement>('[data-state]')];
        const part =
            parts.find((el) => el.dataset.state!.split(' ').includes(state)) ??
            parts.find((el) => el.dataset.state === 'error')!;
        for (const el of parts) el.hidden = el !== part;
        return part;
    };
    const fill = (answer: Answer) => {
        for (const el of page.querySelectorAll('[data-alert-email]')) el.textContent = answer.email ?? 'your address';
        for (const input of page.querySelectorAll<HTMLInputElement>('input[name="topics"]')) {
            input.checked = answer.topics?.includes(Number(input.value)) ?? false;
        }
        for (const input of page.querySelectorAll<HTMLInputElement>('input[name="last_minute"]')) {
            input.checked = answer.last_minute ?? false;
        }
    };
    const act = async (path: string) => {
        const answer = await post(path, { token });
        if (answer.state === 'error') {
            page.querySelector('[data-state]:not([hidden]) [data-alert-status]')!.textContent = TRY_AGAIN;
            return;
        }
        show(answer.state).focus();
    };

    void post('link', { token, purpose }).then((answer) => {
        fill(answer);
        show(answer.state);
    });

    for (const button of page.querySelectorAll<HTMLButtonElement>('[data-alert-action]')) {
        button.addEventListener('click', () => void whileBusy(button, () => act(button.dataset.alertAction!)));
    }

    const topicsForm = page.querySelector<HTMLFormElement>('[data-alert-topics]');
    topicsForm?.addEventListener('submit', (event) => {
        event.preventDefault();
        const status = topicsForm.querySelector<HTMLElement>('[data-alert-status]')!;
        const topics = checked(topicsForm);
        if (topics.length === 0) {
            status.textContent = `${PICK_ONE} To stop the emails, unsubscribe below.`;
            return;
        }
        status.textContent = '';
        void whileBusy(topicsForm.querySelector<HTMLButtonElement>('button[type="submit"]')!, async () => {
            const answer = await post('preferences', { token, topics, lastMinute: lastMinute(topicsForm) });
            if (answer.state === 'saved' && answer.next_token) {
                // The link from the email is spent. This one keeps the open page working, also after a reload.
                token = answer.next_token;
                history.replaceState(null, '', `#${token}`);
                status.textContent = 'Saved. Your next email uses these choices.';
            } else if (answer.state === 'error') {
                status.textContent = TRY_AGAIN;
            } else {
                show(answer.state).focus();
            }
        });
    });
}
