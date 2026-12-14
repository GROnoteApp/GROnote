
                (() => {
                    const settings = document.getElementById('view-settings');
                    if (!settings || settings.dataset.categoryGroupsBound) return;
                    const groups = [
                        ['YOUR GARDEN', ['growing-locations-settings', 'my-plant-library-settings']],
                        ['PREFERENCES', ['scanner-preference-settings', 'profile-settings']],
                        ['ACCOUNT & DATA', ['gronote-account-security', 'supabase-cloud-admin-settings']]
                    ];
                    const fragment = document.createDocumentFragment();
                    groups.forEach(([heading, ids]) => {
                        const section = document.createElement('section');
                        section.className = 'space-y-3';
                        const title = document.createElement('h3');
                        title.className = 'px-1 pt-2 text-sm font-semibold tracking-wide';
                        title.style.color = '#4b5563';
                        title.textContent = heading;
                        section.appendChild(title);
                        ids.forEach(id => {
                            const panel = document.getElementById(id);
                            if (panel) section.appendChild(panel);
                        });
                        fragment.appendChild(section);
                    });
                    const session = document.getElementById('settings-account-session');
                    const insertionPoint = session ? session.nextSibling : document.getElementById('scanner-preference-settings');
                    if (insertionPoint) settings.insertBefore(fragment, insertionPoint);
                    else settings.appendChild(fragment);
                    settings.dataset.categoryGroupsBound = 'true';
                })();
            