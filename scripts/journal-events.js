/* External click handling for the static Journal controls. */
(() => {
    const actions = {
        'close-journal': () => window.closeJournalModal?.(),
        'open-journal-plant-icon': () => window.openJournalPlantIconModal?.(),
        'manage-journal-feed-reminder': () => window.manageJournalFeedReminder?.(),
        'save-journal-plant-quantity': () => window.saveJournalPlantQuantity?.(),
        'save-journal-plant-details': () => window.saveJournalPlantDetails?.(),
        'cancel-journal-plant-details-edit': () => window.toggleJournalPlantDetailsEdit?.(false),
        'open-ai-growing-guide': () => window.openAiGrowingGuide?.(),
        'rewrite-journal-plant-nfc-tag': () => window.rewriteJournalPlantNfcTag?.(),
        'unassign-journal-plant-tag': () => window.unassignJournalPlantTag?.(),
        'toggle-journal-location-menu': () => window.toggleJournalLocationMenu?.(),
        'toggle-feed-reminder-inputs': () => window.toggleFeedReminderInputs?.(),
        'apply-nutrient-selection': () => window.applyNutrientSelection?.(),
        'cancel-journal-log-edit': () => window.cancelJournalLogEdit?.(),
        'close-delete-modal': () => window.closeDeleteModal?.(),
        'close-journal-plant-icon': () => window.closeJournalPlantIconModal?.(),
        'save-journal-plant-icon-crop': () => window.saveJournalPlantIconCrop?.(),
        'remove-journal-plant-icon': () => window.removeJournalPlantIcon?.(),
        'open-journal-camera': () => document.getElementById('journal-camera-input')?.click(),
        'open-journal-icon-file': () => document.getElementById('journal-icon-file-input')?.click(),
        'close-journal-amount-editor': () => document.getElementById('journal-amount-editor')?.classList.add('hidden')
    };

    document.addEventListener('click', event => {
        const control = event.target.closest('[data-gr-action]');
        if (!control) return;
        const action = actions[control.dataset.grAction];
        if (action) action();
    });
})();
