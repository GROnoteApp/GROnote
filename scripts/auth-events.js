/*
 * GROnote account-screen event handlers.
 * Delegated handlers keep inline JavaScript out of the authentication markup.
 */
(() => {
    'use strict';

    const invoke = (name) => {
        const handler = window[name];
        if (typeof handler === 'function') handler();
        else console.error('GROnote account handler is unavailable:', name);
    };

    const uiActions = {
        'show-plants': () => window.switchTab('plants'),
        'show-scanner': () => window.switchTab('scanner'),
        'add-plant': () => window.openAddPlantModal(),
        'show-active-plants': () => window.setPlantArchiveView('active'),
        'show-settings': () => window.switchTab('settings'),
        'toggle-plant-search': () => window.togglePlantSearch(),
        'show-compost': () => window.setPlantArchiveView('archived'),
        'start-nfc-scan': () => window.startNfcScan(),
        'start-qr-scan': () => window.startQrScan(),
        'close-scan-options': () => window.closeScanOptions(),
        'stop-qr-scan': () => window.stopQrScan(),
        'stop-nfc-scan': () => window.stopNfcScan(),
        'save-scanner-preference': () => window.saveScannerPreference(),
        'open-feedback': () => window.openFeedbackModal(),
        'close-feedback': () => window.closeFeedbackModal(),
        'remove-feedback-screenshot': () => window.removeFeedbackScreenshot(),
        'close-plant-modal': () => window.closePlantModal()
    };

    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const actionElement = target && target.closest('[data-ui-action]');
        if (!actionElement) return;
        const action = uiActions[actionElement.dataset.uiAction];
        if (action) action();
    });

    document.addEventListener('input', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-input="render-plants"]')) {
            if (typeof window.renderPlants === 'function') window.renderPlants();
        }
    });

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-change="render-plants"]')) {
            if (typeof window.renderPlants === 'function') window.renderPlants();
        }
    });

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-change="scanner-preference"]')) {
            if (typeof window.scannerPreferenceChanged === 'function') window.scannerPreferenceChanged();
        }
    });

    const changeActions = {
        'toggle-multisow-fields': () => window.toggleMultisowFields(),
        'update-multisow-labels': () => window.updateMultisowLabels(),
        'update-multisow-total': () => window.updateMultisowTotal()
    };

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const action = changeActions[target.dataset.uiChangeAction];
        if (action) action();
    });

    document.addEventListener('input', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const action = changeActions[target.dataset.uiInputAction];
        if (action) action();
    });

    document.addEventListener('change', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-change="feedback-screenshot"]')) {
            if (typeof window.handleFeedbackScreenshotChange === 'function') window.handleFeedbackScreenshotChange(target);
        }
    });

    document.addEventListener('submit', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-submit="send-feedback"]')) {
            if (typeof window.sendAppFeedback === 'function') window.sendAppFeedback(event);
        }
    });

    document.addEventListener('submit', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-submit="plant-form"]')) {
            if (typeof window.handlePlantSubmit === 'function') window.handlePlantSubmit(event);
        }
    });

    document.addEventListener('click', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-ui-feedback-backdrop]') && event.target === target) {
            if (typeof window.closeFeedbackModal === 'function') window.closeFeedbackModal();
        }
    });

    document.addEventListener('keydown', (event) => {
        const target = event.target;
        if (event.key === 'Escape' && target instanceof Element && target.matches('[data-ui-keydown="plant-search"]')) {
            if (typeof window.togglePlantSearch === 'function') window.togglePlantSearch(false);
        }
    });

    const actions = {
        login: 'handleSupabaseLogin',
        'reset-password': 'handleSupabasePasswordReset',
        'show-signup': 'showSupabaseSignUpView',
        'sign-up': 'handleSupabaseSignUp',
        'show-login': 'showSupabaseLoginView',
        'change-password': 'handleSupabaseChangePassword',
        'sign-out': 'handleSupabaseSignOut',
        'complete-invite': 'completeFloraInviteRegistration',
        'send-invite-recovery': 'sendFloraInviteRecoveryEmail',
        'leave-invite': 'leaveFloraInviteScreen'
    };

    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        const actionElement = target.closest('[data-auth-action]');
        if (actionElement) {
            const action = actionElement.dataset.authAction;
            if (action === 'show-signup') event.preventDefault();

            if (action === 'toggle-invite-password') {
                const handler = window.toggleFloraInvitePasswordVisibility;
                if (typeof handler === 'function') handler(actionElement.dataset.authPasswordTarget, actionElement);
                else console.error('GROnote invitation password handler is unavailable.');
                return;
            }

            const handlerName = actions[action];
            if (handlerName) invoke(handlerName);
        }

        const visibilityButton = target.closest('[data-auth-password-toggle="true"]');
        if (visibilityButton) {
            const input = document.getElementById(visibilityButton.dataset.authPasswordTarget || '');
            if (!input) return;
            const showing = input.type === 'password';
            input.type = showing ? 'text' : 'password';
            visibilityButton.setAttribute('aria-pressed', String(showing));
            visibilityButton.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
            const label = visibilityButton.querySelector('span');
            if (label) label.textContent = showing ? 'Hide' : 'Show';
        }
    });

    document.addEventListener('input', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-auth-password-strength="true"]')) {
            const handler = window.updateFloraInvitePasswordStrength;
            if (typeof handler === 'function') handler();
        }
    });

    document.addEventListener('keydown', (event) => {
        const target = event.target;
        if (!(target instanceof Element) || !target.matches('[data-auth-enter-login="true"]')) return;
        if (event.key !== 'Enter') return;
        event.preventDefault();
        invoke('handleSupabaseLogin');
    });
})();
