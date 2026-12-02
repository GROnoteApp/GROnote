/*
 * GROnote login event handlers.
 * Uses a same-origin script for login actions so those controls no longer
 * require inline JavaScript event attributes.
 */
(() => {
    'use strict';

    const login = () => {
        if (typeof window.handleSupabaseLogin === 'function') {
            window.handleSupabaseLogin();
        } else {
            console.error('GROnote login handler is unavailable.');
        }
    };

    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const loginButton = target?.closest('[data-auth-action="login"]');
        if (loginButton) login();
    });

    document.addEventListener('keydown', (event) => {
        const target = event.target;
        if (!(target instanceof Element) || !target.matches('[data-auth-enter-login="true"]')) return;
        if (event.key !== 'Enter') return;

        // Let the existing login function handle empty-field validation.
        // Prevent the browser's default Enter behaviour from submitting or
        // reloading the page before the asynchronous login flow starts.
        event.preventDefault();
        login();
    });
})();
