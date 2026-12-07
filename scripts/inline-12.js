
(function () {
    function bindPickerSearch(details) {
        const list = details?.querySelector('.plant-picker-panel');
        const search = list?.querySelector('.plant-picker-search');
        if (!list || !search || search.dataset.bound === 'true') return;
        search.dataset.bound = 'true';
        const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();
        const applyFilter = () => {
            const query = normalize(search.value);
            const terms = query.split(/\s+/).filter(Boolean);
            const scroller = list.querySelector('.plant-picker-scroll-area') || list;
            scroller.querySelectorAll('label').forEach(label => {
                const checkbox = label.querySelector('input[type="checkbox"]');
                if (!checkbox) return;
                const searchableText = normalize(label.textContent + ' ' + checkbox.value);
                const matches = terms.every(term => searchableText.includes(term));
                label.style.setProperty('display', matches ? '' : 'none', matches ? '' : 'important');
            });
            scroller.querySelectorAll('fieldset, section').forEach(group => {
                const options = Array.from(group.querySelectorAll('label')).filter(label => label.querySelector('input[type="checkbox"]'));
                if (!options.length) return;
                const hasMatch = options.some(label => label.style.getPropertyValue('display') !== 'none');
                group.style.setProperty('display', hasMatch ? '' : 'none', hasMatch ? '' : 'important');
            });
        };
        search.addEventListener('input', applyFilter);
        search.addEventListener('search', applyFilter);
    }

    function buildJournalPicker(sourceId, hostId, title, checkboxName) {
        const source = document.getElementById(sourceId);
        const host = document.getElementById(hostId);
        if (!source || !host) return null;
        const details = source.cloneNode(true);
        details.classList.add('journal-growing-picker');
        details.querySelectorAll('.plant-picker-close').forEach(closeButton => {
            closeButton.type = 'button';
            closeButton.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                details.open = false;
                details.querySelector('summary')?.focus();
            });
            closeButton.style.setProperty('pointer-events', 'auto', 'important');
            closeButton.style.setProperty('z-index', '1105', 'important');
        });
        details.querySelector('.plant-picker-search')?.removeAttribute('data-bound');
        bindPickerSearch(details);
        details.removeAttribute('id');
        details.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
        details.querySelectorAll('input[type="checkbox"]').forEach(input => {
            input.name = checkboxName;
            input.checked = false;
        });
        details.querySelectorAll('button.plant-growing-done').forEach(button => button.remove());
        const panel = details.querySelector('.plant-picker-panel');
        if (panel && !panel.querySelector('.plant-growing-done')) {
            const done = document.createElement('button');
            done.type = 'button';
            done.className = 'plant-growing-done';
            done.textContent = 'Done';
            done.addEventListener('click', () => {
                details.open = false;
                details.querySelector('summary')?.focus();
            });
            panel.appendChild(done);
        }
        const summary = details.querySelector('summary');
        if (summary) {
            const label = summary.querySelector('span') || summary;
            label.textContent = title;
        }
        details.classList.add('w-full');
        details.querySelectorAll('.plant-picker-panel').forEach(panel => {
            panel.classList.add('max-h-64', 'overflow-y-auto');
        });
        host.replaceChildren(details);
        const list = details.querySelector('.plant-picker-panel');
        const other = list?.querySelector('input[type="text"]');
        if (other) {
            other.value = '';
            other.removeAttribute('id');
        }
        const updateLabel = () => {
            const values = Array.from(details.querySelectorAll('input[name="' + checkboxName + '"]:checked'))
                .filter(input => input.value !== 'Other').map(input => input.value);
            if (other?.value.trim()) values.push(other.value.trim());
            const label = summary?.querySelector('span') || summary;
            if (label) label.textContent = values.length ? values.join(', ') : title;
        };
        details.addEventListener('change', updateLabel);
        other?.addEventListener('input', updateLabel);
        details.addEventListener('toggle', () => {
            document.body.classList.toggle('plant-growing-modal-open',
                !!document.querySelector('#journal-medium-picker details[open], #journal-setup-picker details[open], #plant-medium-dropdown[open], #plant-setup-dropdown[open]'));
            if (details.open) {
                document.querySelectorAll('#journal-medium-picker details, #journal-setup-picker details').forEach(item => {
                    if (item !== details) item.open = false;
                });
            }
        });
        details._journalValues = () => {
            const values = Array.from(details.querySelectorAll('input[name="' + checkboxName + '"]:checked'))
                .filter(input => input.value !== 'Other').map(input => input.value);
            if (other?.value.trim()) values.push(other.value.trim());
            return [...new Set(values)];
        };
        details._setJournalValues = rawValues => {
            const values = (Array.isArray(rawValues) ? rawValues : String(rawValues || '').split(/\s*[·,]\s*/))
                .map(value => String(value || '').trim()).filter(Boolean);
            const customValues = [];
            details.querySelectorAll('input[name="' + checkboxName + '"]').forEach(input => {
                if (input.value === 'Other') {
                    input.checked = values.some(value => !Array.from(details.querySelectorAll('input[name="' + checkboxName + '"]')).some(option => option.value !== 'Other' && option.value.toLocaleLowerCase() === value.toLocaleLowerCase()));
                } else {
                    input.checked = values.some(value => value.toLocaleLowerCase() === input.value.toLocaleLowerCase());
                }
            });
            const known = Array.from(details.querySelectorAll('input[name="' + checkboxName + '"]'))
                .filter(input => input.value !== 'Other').map(input => input.value.toLocaleLowerCase());
            values.forEach(value => { if (!known.includes(value.toLocaleLowerCase())) customValues.push(value); });
            if (other) other.value = customValues.join(', ');
            updateLabel();
        };
        updateLabel();
        return details;
    }

    function init() {
        const medium = document.getElementById('plant-medium-dropdown');
        const setup = document.getElementById('plant-setup-dropdown');
        const mediumHost = document.getElementById('journal-medium-picker');
        const setupHost = document.getElementById('journal-setup-picker');
        // Keep the real Add Plant controls and their original event handlers.
        // Placeholders let us move those exact nodes into the journal and restore
        // them to their original positions when the journal closes.
        const mediumHome = medium?.parentNode;
        const setupHome = setup?.parentNode;
        const mediumPlaceholder = medium ? document.createComment('plant-medium-dropdown-home') : null;
        const setupPlaceholder = setup ? document.createComment('plant-setup-dropdown-home') : null;
        if (medium && mediumHome) mediumHome.insertBefore(mediumPlaceholder, medium);
        if (setup && setupHome) setupHome.insertBefore(setupPlaceholder, setup);
        const readValues = (details, name) => {
            if (!details) return [];
            const values = Array.from(details.querySelectorAll('input[type="checkbox"][name="' + name + '"]:checked'))
                .filter(input => input.value !== 'Other').map(input => input.value);
            const other = details.querySelector('input[type="text"], input:not([type])');
            if (other?.value.trim()) values.push(...other.value.split(/\\s*,\\s*/).filter(Boolean));
            return [...new Set(values)];
        };
        const setValues = (details, name, rawValues) => {
            if (!details) return;
            const values = (Array.isArray(rawValues) ? rawValues : String(rawValues || '').split(/\\s*[·,]\\s*/))
                .map(value => String(value || '').trim()).filter(Boolean);
            const options = Array.from(details.querySelectorAll('input[type="checkbox"][name="' + name + '"]'));
            const known = options.filter(input => input.value !== 'Other').map(input => input.value.toLocaleLowerCase());
            options.forEach(input => {
                input.checked = input.value === 'Other'
                    ? values.some(value => !known.includes(value.toLocaleLowerCase()))
                    : values.some(value => value.toLocaleLowerCase() === input.value.toLocaleLowerCase());
            });
            const other = details.querySelector('input[type="text"], input:not([type])');
            if (other) other.value = values.filter(value => !known.includes(value.toLocaleLowerCase())).join(', ');
            details.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const mountSharedGrowingPickers = () => {
            if (medium && mediumHost && medium.parentNode !== mediumHost) {
                medium.open = false;
                medium.classList.add('journal-growing-picker');
                mediumHost.replaceChildren(medium);
            }
            if (setup && setupHost && setup.parentNode !== setupHost) {
                setup.open = false;
                setup.classList.add('journal-growing-picker');
                setupHost.replaceChildren(setup);
            }
        };
        window.restoreSharedGrowingPickers = () => {
            [medium, setup].forEach((details, index) => {
                const placeholder = index === 0 ? mediumPlaceholder : setupPlaceholder;
                if (!details || !placeholder?.parentNode) return;
                details.open = false;
                details.classList.remove('journal-growing-picker');
                placeholder.parentNode.insertBefore(details, placeholder);
            });
            document.body.classList.remove('plant-growing-modal-open');
        };
        window.refreshJournalGrowingPickers = mountSharedGrowingPickers;
        window.getJournalMediumValues = () => readValues(medium, 'plant-medium-option');
        window.getJournalSetupValues = () => readValues(setup, 'plant-setup-option');
        const heatedTemperatureField = document.getElementById('heated-propagator-temperature-field');
        const heatedTemperatureInput = document.getElementById('heated-propagator-temperature');
        const syncHeatedTemperatureField = () => {
            const selected = !!setup?.querySelector('input[name="plant-setup-option"][value="Heated propagator"]:checked');
            heatedTemperatureField?.classList.toggle('hidden', !selected);
            if (!selected && heatedTemperatureInput) heatedTemperatureInput.value = '';
        };
        setup?.addEventListener('change', syncHeatedTemperatureField);
        window.setJournalGrowingValues = (mediumValues, setupValues) => {
            setValues(medium, 'plant-medium-option', mediumValues);
            setValues(setup, 'plant-setup-option', setupValues);
            syncHeatedTemperatureField();
            // Search is an input too; reset it and notify the filter handlers
            // so every option is visible when either picker is opened.
            [medium, setup].forEach(details => {
                const search = details?.querySelector('.plant-picker-search');
                if (search) {
                    search.value = '';
                    search.dispatchEvent(new Event('input', { bubbles: true }));
                }
            });
        };
        // The native controls are initialised by the Add Plant UI; move them only
        // when a journal is actually opened.
        
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
    else init();
})();
