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
        'duplicate-journal-plant': () => {
            const plantId = document.getElementById('log-plant-id')?.value;
            if (plantId) window.duplicatePlantJournal?.(plantId);
        },
        'download-journal-pdf': () => {
            const plantId = document.getElementById('log-plant-id')?.value;
            if (plantId) window.downloadPlantJournalPDF?.(plantId);
        },
        'start-journal-qr-scan': () => window.startQrScan?.('journal-link'),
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

    const runAction = control => {
        const action = actions[control.dataset.grAction];
        if (action) action();
    };

    const journalOptionsMenu = document.getElementById('journal-options-menu');
    journalOptionsMenu?.addEventListener('click', event => {
        event.stopPropagation();
        const control = event.target.closest('[data-gr-action]');
        if (!control) return;
        journalOptionsMenu.open = false;
        const action = control.dataset.grAction;
        if (action === 'edit-journal-plant-details') {
            window.toggleJournalPlantDetailsEdit?.();
        } else if (action === 'toggle-journal-amount-editor') {
            document.getElementById('journal-amount-editor')?.classList.toggle('hidden');
        } else if (action === 'toggle-journal-plant-archive') {
            const plantId = document.getElementById('log-plant-id')?.value;
            if (plantId) window.togglePlantArchive?.(plantId);
        } else if (action === 'delete-journal-plant') {
            const plantId = document.getElementById('log-plant-id')?.value;
            if (plantId) window.promptDeletePlant?.(plantId);
        }
    });

    const plantIconModal = document.getElementById('journal-plant-icon-modal');
    plantIconModal?.addEventListener('click', event => {
        if (event.target === plantIconModal) window.closeJournalPlantIconModal?.();
    });

    const plantIconCropViewport = document.getElementById('journal-icon-crop-viewport');
    plantIconCropViewport?.addEventListener('pointerdown', event => window.startJournalIconCropDrag?.(event));
    plantIconCropViewport?.addEventListener('pointermove', event => window.moveJournalIconCropDrag?.(event));
    plantIconCropViewport?.addEventListener('pointerup', event => window.endJournalIconCropDrag?.(event));
    plantIconCropViewport?.addEventListener('pointercancel', event => window.endJournalIconCropDrag?.(event));

    document.addEventListener('input', event => {
        if (event.target?.id === 'journal-icon-zoom') window.updateJournalIconCropPreview?.();
    });

    document.addEventListener('change', event => {
        const control = event.target;
        if (control?.id === 'journal-icon-file-input') {
            window.handleJournalPlantIconFile?.(control);
        }
    });

    document.addEventListener('click', event => {
        const control = event.target.closest('[data-gr-action]');
        if (!control || control.closest('#journal-options-menu')) return;
        runAction(control);
    });
})();
