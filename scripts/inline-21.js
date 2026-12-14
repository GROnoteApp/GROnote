
(function () {
    const sync = () => {
        const selected = Array.from(document.querySelectorAll('#plant-setup-options input[name="plant-setup-option"]:checked'))
            .some(input => input.value === 'Heated propagator');
        const field = document.getElementById('plant-heated-propagator-temperature-field');
        const input = document.getElementById('plant-heated-propagator-temperature');
        field?.classList.toggle('hidden', !selected);
        if (!selected && input) input.value = '';
    };
    window.syncHeatedPropagatorTemperatureField = sync;
    document.addEventListener('change', event => {
        if (event.target?.matches('#plant-setup-options input[name="plant-setup-option"]')) sync();
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync, { once: true });
    else sync();
})();
