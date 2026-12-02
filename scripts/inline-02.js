
        // Do not let the first-paint guard or mobile refresh interstitial trap the
        // user indefinitely if the main application startup cannot finish.
        window.setTimeout(() => {
            if (document.documentElement.classList.contains('flora-auth-pending')) {
                console.error('GROnote emergency startup fallback activated.');
                document.documentElement.classList.remove('flora-auth-pending', 'flora-refresh-navigation');
                document.documentElement.classList.add('flora-startup-emergency');
                document.getElementById('mobile-refresh-screen')?.classList.add('is-hidden');
                document.getElementById('mobile-welcome-screen')?.classList.add('is-hidden');
            }
        }, 20000);
    