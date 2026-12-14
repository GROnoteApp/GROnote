
(function () {
    const panels = [
        ['plant-medium-dropdown', 'plant-medium-options'],
        ['plant-setup-dropdown', 'plant-setup-options']
    ];

    function structurePanel(panel) {
        if (!panel) return;
        let scroller = panel.querySelector(':scope > .plant-picker-scroll-area');
        if (!scroller) {
            scroller = document.createElement('div');
            scroller.className = 'plant-picker-scroll-area';
            panel.appendChild(scroller);
        }
        let topbar = panel.querySelector(':scope > .plant-picker-topbar');
        if (!topbar) {
            topbar = document.createElement('div');
            topbar.className = 'plant-picker-topbar';
            panel.appendChild(topbar);
        }
        let footer = panel.querySelector(':scope > .plant-picker-footer');
        if (!footer) {
            footer = document.createElement('div');
            footer.className = 'plant-picker-footer';
            footer.setAttribute('role', 'group');
            footer.setAttribute('aria-label', 'Picker actions');
            panel.appendChild(footer);
        }

        // Keep search and the custom "Other" entry visible above the
        // independently scrolling options list.
        const search = panel.querySelector('.plant-picker-search');
        const customEntry = panel.querySelector('[data-custom-option="medium"], [data-custom-option="setup"]');
        if (search && search.parentNode !== topbar) topbar.appendChild(search);
        if (customEntry && customEntry.parentNode !== topbar) topbar.appendChild(customEntry);

        // Bind filtering to the real shared Add Plant search fields. The
        // previous handler was attached only to the retired journal clones.
        if (search && search.dataset.sharedSearchBound !== 'true') {
            search.dataset.sharedSearchBound = 'true';
            const normalize = value => String(value || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLocaleLowerCase()
                .trim();
            const applyFilter = () => {
                const terms = normalize(search.value).split(/\s+/).filter(Boolean);
                scroller.querySelectorAll('label').forEach(label => {
                    const checkbox = label.querySelector('input[type="checkbox"]');
                    if (!checkbox) return;
                    const haystack = normalize(label.textContent + ' ' + checkbox.value);
                    const matches = terms.every(term => haystack.includes(term));
                    label.style.setProperty('display', matches ? '' : 'none', matches ? '' : 'important');
                });
                scroller.querySelectorAll('fieldset, section').forEach(group => {
                    const labels = Array.from(group.querySelectorAll('label'))
                        .filter(label => label.querySelector('input[type="checkbox"]'));
                    if (!labels.length) return;
                    const hasMatch = labels.some(label => label.style.getPropertyValue('display') !== 'none');
                    group.style.setProperty('display', hasMatch ? '' : 'none', hasMatch ? '' : 'important');
                });
            };
            search.addEventListener('input', applyFilter);
            search.addEventListener('search', applyFilter);
        }

        // Keep the Done action in its own stationary footer.
        const done = panel.querySelector('.plant-growing-done');
        if (done && done.parentNode !== footer) footer.appendChild(done);

        // Only the remaining option content scrolls. The search/custom
        // entry stay fixed above it; the close tab and footer stay fixed too.
        Array.from(panel.children).forEach(child => {
            if (child !== scroller && child !== topbar && child !== footer && !child.classList.contains('plant-picker-close')) {
                scroller.appendChild(child);
            }
        });
    }

    panels.forEach(([dropdownId, panelId]) => {
        const dropdown = document.getElementById(dropdownId);
        const panel = document.getElementById(panelId);
        if (!dropdown || !panel) return;

        structurePanel(panel);
        const observer = new MutationObserver(() => structurePanel(panel));
        observer.observe(panel, { childList: true });
        dropdown.addEventListener('toggle', () => {
            if (dropdown.open) structurePanel(panel);
        });
    });
})();
