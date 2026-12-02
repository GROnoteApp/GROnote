
(() => {
    const sync = document.getElementById('app-footer-sync-info');
    const logout = document.getElementById('desktop-footer-logout');
    const slogan = document.getElementById('gronote-footer-watermark');
    if (!sync || !logout || !slogan || sync.dataset.midpointBound === 'true') return;
    sync.dataset.midpointBound = 'true';
    const update = () => {
        const settingsActive = document.querySelector('#view-settings:not(.hidden)') &&
            document.getElementById('app-feedback-footer')?.classList.contains('gronote-settings-active');
        if (!settingsActive) {
            sync.style.removeProperty('top');
            return;
        }
        const logoutRect = logout.getBoundingClientRect();
        const sloganRect = slogan.getBoundingClientRect();
        if (!logoutRect.height || !sloganRect.height || sloganRect.top <= logoutRect.bottom) return;
        const midpoint = logoutRect.bottom + (sloganRect.top - logoutRect.bottom) / 2;
        sync.style.setProperty('top', midpoint + 'px', 'important');
    };
    const main = document.querySelector('main.overflow-y-auto');
    window.addEventListener('resize', update, { passive: true });
    main?.addEventListener('scroll', update, { passive: true });
    new MutationObserver(update).observe(document.getElementById('app-feedback-footer'), { attributes: true, attributeFilter: ['class','style'] });
    new MutationObserver(update).observe(document.getElementById('view-settings'), { attributes: true, attributeFilter: ['class','style'] });
    update();
    window.addEventListener('load', update, { once: true });
    document.fonts?.ready.then(update);
})();
