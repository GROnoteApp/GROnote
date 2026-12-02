
        // Identify a browser reload before the first page paint so the welcome
        // overlay never flashes ahead of the refresh screen.
        try {
            const navigation = performance.getEntriesByType('navigation')[0];
            if (navigation && navigation.type === 'reload' &&
                !document.documentElement.classList.contains('flora-login-navigation')) {
                document.documentElement.classList.add('flora-refresh-navigation');
            }
        } catch (error) {
            console.warn('Could not identify page navigation type:', error);
        }
    