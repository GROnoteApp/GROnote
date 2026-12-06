
(function () {
    const select = document.getElementById('plant-medium');
    const dropdown = document.getElementById('plant-medium-dropdown');
    const list = document.getElementById('plant-medium-options');
    const label = document.getElementById('plant-medium-selected-label');
    if (!select || !dropdown || !list || !label) return;

    function selectedValues() {
        return Array.from(list.querySelectorAll('input[name="plant-medium-option"]:checked')).map(input => input.value);
    }

    function syncLabel() {
        const values = selectedValues();
        label.textContent = values.length ? values.join(', ') : 'Medium';
    }

    function makeOption(option) {
        const row = document.createElement('label');
        row.className = 'flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.name = 'plant-medium-option';
        checkbox.value = option.value;
        checkbox.className = 'h-4 w-4 shrink-0 accent-emerald-600';
        checkbox.addEventListener('change', syncLabel);
        const text = document.createElement('span');
        text.textContent = option.textContent;
        row.append(checkbox, text);
        return row;
    }

    function buildOptions() {
        const existingSearch = list.querySelector('.plant-picker-search');
        list.replaceChildren();
        const search = existingSearch || document.createElement('input');
        search.type = 'search';
        search.className = 'plant-picker-search w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-600 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100';
        search.placeholder = 'Search growing mediums...';
        search.setAttribute('aria-label', 'Search growing mediums');
        search.autocomplete = 'off';
        list.appendChild(search);
        const closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'plant-picker-close';
        closeButton.setAttribute('aria-label', 'Close growing medium options');
        const closeIcon = document.createElement('i');
        closeIcon.className = 'fa-solid fa-xmark';
        closeIcon.setAttribute('aria-hidden', 'true');
        closeButton.appendChild(closeIcon);
        closeButton.addEventListener('click', function (event) {
            event.preventDefault();
            event.stopPropagation();
            dropdown.open = false;
        });
        list.appendChild(closeButton);
        Array.from(select.children).forEach(group => {
            if (group.tagName === 'OPTGROUP') {
                const section = document.createElement('section');
                const heading = document.createElement('h4');
                heading.className = 'text-xs font-bold text-slate-600 dark:text-slate-300 mb-2';
                heading.textContent = group.label;
                section.appendChild(heading);
                const items = document.createElement('div');
                items.className = 'flex flex-col gap-1';
                Array.from(group.children).forEach(option => items.appendChild(makeOption(option)));
                section.appendChild(items);
                list.appendChild(section);
            } else if (group.tagName === 'OPTION' && group.value) {
                list.appendChild(makeOption(group));
            }
        });
    }

    window.getSelectedPlantMediums = function () {
        return selectedValues();
    };

    window.setSelectedPlantMediums = function (saved) {
        const values = Array.isArray(saved) ? saved : String(saved || '').split(' · ').filter(Boolean);
        values.forEach(value => {
            if (!Array.from(select.options).some(option => option.value === value)) {
                const legacyOption = document.createElement('option');
                legacyOption.value = value;
                legacyOption.textContent = value + ' (saved value)';
                select.add(legacyOption);
            }
        });
        buildOptions();
        list.querySelectorAll('input[name="plant-medium-option"]').forEach(input => {
            input.checked = values.includes(input.value);
        });
        syncLabel();
    };

    dropdown.addEventListener('toggle', function () {
        if (dropdown.open) syncLabel();
    });
    document.addEventListener('click', function (event) {
        if (dropdown.open && !dropdown.contains(event.target)) dropdown.open = false;
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && dropdown.open) {
            dropdown.open = false;
            document.getElementById('plant-medium-trigger').focus();
        }
    });
    buildOptions();
    syncLabel();
})();
