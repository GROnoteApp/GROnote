/* External delegated event handling for QR/NFC controls in the Add Plant form. */
(() => {
    const actions = {
        'start-link-scan': () => window.startQrScan?.('link'),
        'write-nfc-tag': () => window.writePlantNfcTag?.()
    };

    document.addEventListener('click', event => {
        const control = event.target.closest('[data-gr-qr-action]');
        if (!control) return;
        const action = actions[control.dataset.grQrAction];
        if (action) action();
    });
})();
