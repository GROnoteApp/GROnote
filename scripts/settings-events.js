/* External event handling for Settings and account-preference controls. */
(() => {
    'use strict';

    const clickActions = {
        'verify-mfa-enrollment': () => window.verifyGROnoteMfaEnrollment?.(),
        'change-sign-in-email': () => window.requestSignInEmailChange?.(),
        'save-profile-preferences': () => window.saveBrandingSettings?.(),
        'add-location': () => window.addPlantLocation?.(),
        'add-library-plant': () => window.addPlantToPersonalLibrary?.(),
        'refresh-admin-users': () => window.refreshFloraAdminUsers?.(),
        'close-profile-saved': () => window.closeProfilePreferencesSavedModal?.(),
        'close-scanner-saved': () => window.closeScannerPreferenceSavedModal?.(),
        'close-growing-picker': control => {
            const details = control.closest('details#plant-medium-dropdown, details#plant-setup-dropdown')
                || document.getElementById('plant-medium-dropdown')
                || document.getElementById('plant-setup-dropdown');
            if (details) details.open = false;
        }
    };

    document.addEventListener('click', event => {
        const target = event.target instanceof Element ? event.target.closest('[data-gr-settings-action]') : null;
        if (!target) return;
        if (target.dataset.grSettingsAction === 'close-growing-picker') {
            event.preventDefault();
            event.stopPropagation();
        }
        clickActions[target.dataset.grSettingsAction]?.(target);
    }, true);

    document.addEventListener('change', event => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.matches('[data-gr-settings-change="mfa-toggle"]')) {
            window.handleGROnoteMfaToggle?.(target.checked);
        } else if (target.matches('[data-gr-settings-change="location-header-weather"]')) {
            window.setLocationHeaderWeatherVisibility?.(target.checked);
        }
    });

    document.addEventListener('submit', event => {
        const target = event.target;
        if (!(target instanceof Element) || !target.matches('[data-gr-settings-submit="admin-invite"]')) return;
        event.preventDefault();
        window.inviteFloraAdminUser?.(event);
    });

    document.addEventListener('keydown', event => {
        const target = event.target;
        if (!(target instanceof Element) || !target.matches('[data-gr-settings-keydown="add-location"]')) return;
        if (event.key !== 'Enter') return;
        event.preventDefault();
        window.addPlantLocation?.();
    });
})();
