
(function () {
    const mediumList = document.getElementById('plant-medium-options');
    const setupList = document.getElementById('plant-setup-options');
    if (!mediumList || !setupList) return;

    function addCustomField(list, name, id, placeholder, heading) {
        let panel = list.querySelector('[data-custom-option="' + name + '"]');
        if (!panel) {
            panel = document.createElement('div');
            panel.dataset.customOption = name;
            panel.className = 'mt-2';
            const input = document.createElement('input');
            input.type = 'text';
            input.id = id;
            input.maxLength = 180;
            input.placeholder = placeholder;
            input.autocomplete = 'off';
            input.className = 'w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-sm text-slate-900';
            input.style.setProperty('background-color', '#FFFEF9', 'important');
            input.style.setProperty('color', '#1e293b', 'important');
            panel.append(input);
            input.addEventListener('input', syncPlantOtherFields);
        }
        // Keep the custom-entry field at the very top, even after the medium
        // options are rebuilt when an existing plant is loaded.
        if (list.firstElementChild !== panel) {
            list.insertBefore(panel, list.firstElementChild);
        }
    }

    window.syncPlantOtherFields = function () {
        const mediumInput = document.getElementById('plant-medium-other');
        const setupInput = document.getElementById('plant-setup-other');
        const mediumLabel = document.getElementById('plant-medium-selected-label');
        if (mediumLabel && window.getSelectedPlantMediums) {
            const values = window.getSelectedPlantMediums().filter(value => value !== 'Other');
            const custom = mediumInput?.value.trim();
            if (custom) values.push(custom);
            mediumLabel.textContent = values.length ? values.join(', ') : 'Medium';
        }
        const setupSummary = setupList.closest('details')?.querySelector('summary span');
        if (setupSummary) {
            const values = Array.from(setupList.querySelectorAll('input[name="plant-setup-option"]:checked'))
                .filter(input => input.value !== 'Other').map(input => input.value);
            const custom = setupInput?.value.trim();
            if (custom) values.push(custom);
            setupSummary.textContent = values.length ? values.join(', ') : 'Setup';
        }
    };

    addCustomField(mediumList, 'medium', 'plant-medium-other', 'Other', 'Add your own growing medium');
    addCustomField(setupList, 'setup', 'plant-setup-other', 'Other', 'Add your own growing setup');

    const originalSet = window.setSelectedPlantMediums;
    window.setSelectedPlantMediums = function (saved) {
        if (originalSet) originalSet(saved);
        // The original renderer rebuilds the medium list, so restore the custom-entry field.
        addCustomField(mediumList, 'medium', 'plant-medium-other', 'Other', 'Add your own growing medium');
        window.syncPlantOtherFields();
    };
    mediumList.addEventListener('change', window.syncPlantOtherFields);
    setupList.addEventListener('change', window.syncPlantOtherFields);
    window.syncPlantOtherFields();
})();
