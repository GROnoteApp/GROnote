
(() => {
    const ids = ['plant-medium-dropdown', 'plant-setup-dropdown'];
    const portalBeforeNativeToggle = event => {
        const summary = event.target.closest && event.target.closest('details#plant-medium-dropdown > summary, details#plant-setup-dropdown > summary');
        if (!summary) return;
        const details = summary.parentElement;
        if (details.open || details.classList.contains('plant-growing-picker-portal')) return;
        if (!details.__floraPickerHome) {
            details.__floraPickerHome = { parent: details.parentNode, next: details.nextSibling };
        }
        details.classList.add('plant-growing-picker-portal');
        document.body.appendChild(details);
    };
    document.addEventListener('click', portalBeforeNativeToggle, true);
    ids.forEach(id => {
        const details = document.getElementById(id);
        if (!details || details.dataset.preopenPortalFix === 'true') return;
        details.dataset.preopenPortalFix = 'true';
    });
})();
