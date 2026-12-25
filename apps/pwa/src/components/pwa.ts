import { registerSW } from 'virtual:pwa-register';
import { watchForUpdates } from '../scripts/fresh-page';

window.addEventListener('load', () => {
    const pwaToast = document.querySelector<HTMLDivElement>('#pwa-toast')!;
    const pwaToastMessage = pwaToast.querySelector<HTMLDivElement>('#toast-message')!;
    const pwaCloseBtn = pwaToast.querySelector<HTMLButtonElement>('#pwa-close')!;
    const pwaRefreshBtn = pwaToast.querySelector<HTMLButtonElement>('#pwa-refresh')!;

    let refreshSW: ((reloadPage?: boolean) => Promise<void>) | undefined;

    const refreshCallback = async () => {
        try {
            await refreshSW?.(true);
            window.location.reload();
        } catch (err) {
            console.error('Failed to refresh SW:', err);
        }
    };

    const hidePwaToast = (raf = false) => {
        if (raf) {
            requestAnimationFrame(() => hidePwaToast(false));
            return;
        }
        if (pwaToast.classList.contains('refresh')) pwaRefreshBtn.removeEventListener('click', refreshCallback);

        pwaToast.classList.remove('show', 'refresh');
    };

    const showPwaToast = (offline: boolean) => {
        if (!offline) pwaRefreshBtn.addEventListener('click', refreshCallback);
        requestAnimationFrame(() => {
            hidePwaToast(false);
            if (!offline) pwaToast.classList.add('refresh');
            pwaToast.classList.add('show');
        });
    };

    pwaCloseBtn.addEventListener('click', () => hidePwaToast(true));

    watchForUpdates((message) => {
        pwaToastMessage.textContent = message;
        pwaRefreshBtn.textContent = 'Refresh';
        showPwaToast(false);
    });

    window.addEventListener('online', () => {
        pwaToastMessage.innerHTML = "You're back online. Reload to get the latest events.";
        showPwaToast(false);
    });

    window.addEventListener('offline', () => {
        pwaToastMessage.innerHTML = "You're offline. This is what was last saved on your device.";
        showPwaToast(true);
    });

    refreshSW = registerSW({
        immediate: true,
        onOfflineReady() {
            pwaToastMessage.innerHTML = 'Cebby can now open without a connection.';
            showPwaToast(true);
        },
        // The new service worker has already replaced the saved pages (public/sw-pages.js).
        onNeedRefresh() {
            pwaToastMessage.innerHTML = 'A new version of Cebby is ready. Reload to use it.';
            showPwaToast(false);
        },
        async onRegisteredSW(swScriptUrl) {
            console.log('Service worker registered: ', swScriptUrl);
        },
        onRegisterError(error) {
            console.error('SW registration error', error);
        },
    });
});
