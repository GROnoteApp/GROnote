
document.addEventListener('click', event => {
    document.querySelectorAll('.journal-growing-picker[open]').forEach(details => {
        const panel = details.querySelector('.plant-picker-panel');
        if (!panel) return;
        if (!panel.contains(event.target) && !details.querySelector('summary')?.contains(event.target)) {
            details.open = false;
        }
    });
});
