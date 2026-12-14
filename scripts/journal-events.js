/* External event handling for Growth Journal cards and static Journal controls. */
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
        'remove-journal-log-photo': control => {
            const plantId = decodeURIComponent(control.dataset.plantId || '');
            const logId = decodeURIComponent(control.dataset.logId || '');
            const photoIndex = Number(control.dataset.photoIndex);
            if (plantId && logId && Number.isInteger(photoIndex) && photoIndex >= 0) {
                window.removeJournalLogPhoto?.(plantId, logId, photoIndex);
            }
        },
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

    // Plant cards use delegated events so the Growth Journal still opens under
    // the strict script-src policy (which correctly blocks inline onclick handlers).
    document.addEventListener('click', event => {
        const card = event.target instanceof Element
            ? event.target.closest('.plant-card[data-gronote-journal-plant-id]')
            : null;
        if (!card || event.target.closest('button, a, input, select, textarea, summary, [data-gr-action]')) return;
        const plantId = card.dataset.gronoteJournalPlantId;
        if (plantId) window.openJournalModal?.(plantId);
    });

    document.addEventListener('keydown', event => {
        const card = event.target;
        if (!(card instanceof Element) || !card.matches('.plant-card[data-gronote-journal-plant-id]')) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        const plantId = card.dataset.gronoteJournalPlantId;
        if (plantId) window.openJournalModal?.(plantId);
    });

    document.addEventListener('click', event => {
        const control = event.target.closest('[data-gr-action]');
        if (!control || control.closest('#journal-options-menu')) return;
        runAction(control);
    });
    // Keep Growth Journal form behaviour in this external module rather than inline HTML.
    document.addEventListener('submit', event => {
        const form = event.target;
        if (form instanceof HTMLFormElement && form.hasAttribute('data-gr-journal-log-form')) {
            window.handleJournalLogSubmit?.(event);
        }
    });

    document.addEventListener('change', event => {
        const control = event.target;
        if (!(control instanceof Element)) return;

        switch (control.id) {
            case 'log-date':
            case 'feed-reminder-unit':
                window.updateFeedReminderDateFromInterval?.();
                break;
            case 'log-type':
                window.toggleNutrientLibraryView?.();
                window.toggleGerminationSection?.();
                break;
            case 'nutrient-brand-select':
                window.handleNutrientBrandChange?.();
                break;
            case 'tank-volume-unit':
            case 'watering-can-unit':
            case 'volume-per-plant-unit':
                window.updateJournalEditLivePreview?.();
                break;
            case 'nutrient-watering-can-enabled':
                window.toggleWateringCanFields?.();
                window.updateJournalEditLivePreview?.();
                break;
            case 'feed-reminder-mode':
                window.updateFeedReminderModeUI?.();
                break;
            case 'journal-photo-input':
                window.previewJournalPhotos?.();
                break;
            case 'journal-camera-input':
                window.addJournalCameraPhoto?.();
                break;
        }

        if (control.matches('input[name="harvest-measurement"]')) {
            window.toggleHarvestFields?.();
        }
    });

    document.addEventListener('input', event => {
        const control = event.target;
        if (!(control instanceof Element)) return;

        switch (control.id) {
            case 'log-germinated-amount':
            case 'log-failed-seed-amount':
            case 'log-cuttings-rooted-amount':
            case 'log-failed-cutting-amount':
                window.toggleGerminationSection?.();
                break;
            case 'tank-volume-amount':
                window.toggleWateringCanFields?.();
                window.updateJournalEditLivePreview?.();
                break;
            case 'watering-can-fill':
            case 'volume-per-plant-amount':
                window.updateJournalEditLivePreview?.();
                break;
            case 'feed-reminder-interval':
                window.updateFeedReminderDateFromInterval?.();
                break;
            case 'log-text':
                window.resizeJournalLogTextarea?.();
                break;
            case 'delete-confirmation-input':
                window.updateDeleteConfirmation?.();
                break;
        }
    });

})();