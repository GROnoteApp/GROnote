
    (() => {
        /* Keep the sync details and slogan in the footer's normal document flow.
           Fixed positioning made them float over page content while scrolling. */
        const syncInfo = document.getElementById('app-footer-sync-info');
        const footerWatermark = document.getElementById('gronote-footer-watermark');
        const removePositioning = (element) => {
            if (!element) return;
            ['position', 'left', 'right', 'top', 'bottom', 'transform', 'z-index',
             'width', 'margin', 'padding', 'min-height', 'text-align',
             'justify-content', 'align-items', 'pointer-events']
                .forEach(property => element.style.removeProperty(property));
        };
        removePositioning(syncInfo);
        removePositioning(footerWatermark);
        ['gronote-mobile-watermark', 'gronote-desktop-watermark'].forEach(id => {
            const duplicate = document.getElementById(id);
            if (duplicate) duplicate.remove();
        });
    })();
    