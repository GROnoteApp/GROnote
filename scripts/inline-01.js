
        // Set the auth-flow class before the browser paints the app underneath.
        try {
            const params = new URLSearchParams(window.location.search);
            const isAccountSetupNavigation = params.get('invite') === '1' || params.get('password-recovery') === '1';
            // A login-triggered reload should go straight to the garden, without
            // showing the normal mobile welcome or refresh interstitials.
            const isLoginNavigation = window.sessionStorage.getItem('flora_login_navigation') === 'true';
            if (isLoginNavigation) {
                window.sessionStorage.removeItem('flora_login_navigation');
                document.documentElement.classList.add('flora-login-navigation');
            }
            if (isAccountSetupNavigation) {
                document.documentElement.classList.add('flora-auth-setup-navigation');
            } else {
                // Hold the app behind a neutral startup state until Supabase confirms
                // whether this visitor is signed in. Showing the login panel here causes
                // a visible login flash for returning users on every refresh.
                document.documentElement.classList.add('flora-auth-pending');
            }
        } catch (error) {
            document.documentElement.classList.add('flora-auth-pending');
            console.warn('Could not identify GROnote account setup navigation:', error);
        }
    