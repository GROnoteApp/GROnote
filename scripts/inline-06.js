
                // Bind directly after the library markup is parsed.
                (() => {
                    const button = document.getElementById('my-plant-library-toggle');
                    const panel = document.getElementById('my-plant-library-content');
                    const chevron = document.getElementById('my-plant-library-chevron');
                    if (!button || !panel || button.dataset.toggleBound === 'true') return;
                    button.dataset.toggleBound = 'true';
                    button.addEventListener('click', () => {
                        const willOpen = panel.hasAttribute('hidden');
                        panel.toggleAttribute('hidden', !willOpen);
                        button.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                        if (chevron) chevron.style.transform = willOpen ? 'rotate(180deg)' : 'rotate(0deg)';
                    });
                })();
            