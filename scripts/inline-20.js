
(() => {
    const arrange = panel => {
        if (!panel) return;
        const topbar = panel.querySelector(':scope > .plant-picker-topbar');
        const scroller = panel.querySelector(':scope > .plant-picker-scroll-area');
        const footer = panel.querySelector(':scope > .plant-picker-footer');
        if (!topbar || !scroller || !footer) return;
        // DOM order matters: the previous setup appended the scroller first,
        // which put the header and footer after the scrollable content.
        panel.insertBefore(topbar, scroller);
        panel.appendChild(footer);
    };
    const run = () => {
        document.querySelectorAll('#plant-medium-options, #plant-setup-options, .journal-growing-picker .plant-picker-panel')
            .forEach(arrange);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
    else run();
    document.addEventListener('toggle', event => {
        if (event.target?.matches?.('#plant-medium-dropdown, #plant-setup-dropdown, .journal-growing-picker') && event.target.open) {
            arrange(event.target.querySelector('.plant-picker-panel'));
            arrange(event.target.querySelector('#plant-medium-options, #plant-setup-options'));
        }
    }, true);
})();
