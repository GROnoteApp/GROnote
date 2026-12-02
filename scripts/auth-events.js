/*
 * GROnote authentication event handlers.
 * Kept in a same-origin script so authentication UI does not need inline
 * JavaScript event attributes.
 */
(() => {
    'use strict';

    const callAuthAction = (name) => {
        const action = window[name];
        if (typeof action === 'function') {
            action();
        } else {
            console.error('GROnote authentication action is unavailable:', name);
        }
    };

    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        const passwordToggle = target.closest('[data-auth-toggle-password]');
        if (passwordToggle) {
            const passwordId = passwordToggle.getAttribute('data-auth-toggle-password');
            if (passwordId && typeof window.toggleFloraInvitePasswordVisibility === 'function') {
                window.toggleFloraInvitePasswordVisibility(passwordId, passwordToggle);
            }
            return;
        }

        const actionElement = target.closest('[data-auth-action]');
        if (!actionElement) return;

        const action = actionElement.getAttribute('data-auth-action');
        const actions = {
            'complete-invite': 'completeFloraInviteRegistration',
            'send-invite-recovery': 'sendFloraInviteRecoveryEmail',
            'leave-invite': 'leaveFloraInviteScreen',
            'password-reset': 'handleSupabasePasswordReset',
            login: 'handleSupabaseLogin',
            signup: 'handleSupabaseSignUp',
            'show-signup': 'showSupabaseSignUpView',
            'show-login': 'showSupabaseLoginView',
            'change-password': 'handleSupabaseChangePassword',
            'sign-out': 'handleSupabaseSignOut'
        };

        if (action === 'show-signup') event.preventDefault();

        if (action === 'toggle-login-password') {
            const password = document.getElementById('auth-password');
            const label = actionElement.querySelector('span');
            if (!password || !label) return;
            const showing = password.type === 'password';
            password.type = showing ? 'text' : 'password';
            label.textContent = showing ? 'Hide' : 'Show';
            actionElement.setAttribute('aria-pressed', String(showing));
            return;
        }

        const functionName = actions[action];
        if (functionName) callAuthAction(functionName);
    });

    document.addEventListener('input', (event) => {
        const target = event.target;
        if (target instanceof Element && target.matches('[data-auth-action="invite-password-strength"]')) {
            callAuthAction('updateFloraInvitePasswordStrength');
        }
    });

    document.addEventListener('keydown', (event) => {
        const target = event.target;
        if (!(target instanceof Element) || !target.matches('[data-auth-enter-login="true"]')) return;
        if (event.key !== 'Enter' || !window.matchMedia('(min-width: 768px)').matches) return;

        const email = document.getElementById('auth-email');
        const password = document.getElementById('auth-password');
        if (email?.value.trim() && password?.value) {
            event.preventDefault();
            callAuthAction('handleSupabaseLogin');
        }
    });
})();
