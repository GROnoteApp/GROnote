
                // Bind the settings accordion after its markup is parsed.
                (() => {
                    const button = document.getElementById('growing-locations-toggle');
                    const content = document.getElementById('growing-locations-content');
                    const chevron = document.getElementById('growing-locations-chevron');
                    if (!button || !content || button.dataset.toggleBound) return;
                    button.dataset.toggleBound = 'true';
                    button.addEventListener('click', () => {
                        const isExpanded = button.getAttribute('aria-expanded') === 'true';
                        content.hidden = isExpanded;
                        button.setAttribute('aria-expanded', String(!isExpanded));
                        if (chevron) chevron.style.transform = isExpanded ? '' : 'rotate(180deg)';
                    });
                })();
            