
(function () {
    const pairs = [
        { details: document.getElementById('plant-medium-dropdown'), title: 'Growing Medium' },
        { details: document.getElementById('plant-setup-dropdown'), title: 'Growing Setup' }
    ].filter(item => item.details);

    pairs.forEach(({ details, title }) => {
        if (details.querySelector('.plant-growing-done')) return;
        const done = document.createElement('button');
        done.type = 'button';
        done.className = 'plant-growing-done';
        done.textContent = 'Done';
        done.setAttribute('aria-label', 'Done selecting ' + title.toLowerCase());
        done.addEventListener('click', () => {
            details.open = false;
            details.querySelector('summary')?.focus();
        });
        const options = details.querySelector('#plant-medium-options, #plant-setup-options');
        if (options) options.appendChild(done);
        details.addEventListener('toggle', () => {
            const anyOpen = pairs.some(item => item.details.open);
            document.body.classList.toggle('plant-growing-modal-open', anyOpen);
        });
    });

    // The medium options are rebuilt when restoring an existing plant; keep Done inside the panel.
    if (typeof window.setSelectedPlantMediums === 'function') {
        const originalSetMediums = window.setSelectedPlantMediums;
        window.setSelectedPlantMediums = function (saved) {
            originalSetMediums(saved);
            const details = document.getElementById('plant-medium-dropdown');
            const options = document.getElementById('plant-medium-options');
            const done = details?.querySelector('.plant-growing-done');
            if (options && done && done.parentElement !== options) options.appendChild(done);
        };
    }

    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        const open = pairs.find(item => item.details.open);
        if (open) {
            open.details.open = false;
            open.details.querySelector('summary')?.focus();
        }
    });
})();
