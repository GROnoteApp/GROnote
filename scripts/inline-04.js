
        // Start offline preparation immediately; the service worker caches the app shell in the background.
        if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
            navigator.serviceWorker.register('./service-worker.js')
                .catch(error => console.warn('GROnote offline preparation could not start:', error));
        }
    