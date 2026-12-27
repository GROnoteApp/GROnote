const CACHE_NAME = 'gronote-shell-v157';
const APP_SHELL_FETCH_TIMEOUT_MS = 10_000;
const APP_SHELL = [
    './',
    './index.html',
    './vendor/supabase-sdk.js?v=2.120.0',
    './app.js?v=20261209-1',
    './scripts/garden-backup.js?v=20261227-4',
    './scripts/garden-backup-restore.js?v=20261227-1',
    './scripts/auth-events.js?v=20261203-6',
    './scripts/inline-01.js?v=20261202-1',
    './scripts/inline-02.js?v=20261202-1',
    './scripts/inline-03.js?v=20261202-1',
    './scripts/inline-04.js?v=20261202-1',
    './scripts/inline-05.js?v=20261202-1',
    './scripts/inline-06.js?v=20261202-1',
    './scripts/inline-07.js?v=20261202-1',
    './scripts/inline-08.js?v=20261202-1',
    './scripts/inline-09.js?v=20261202-1',
    './scripts/inline-10.js?v=20261202-1',
    './scripts/inline-11.js?v=20261202-1',
    './scripts/inline-12.js?v=20261202-1',
    './scripts/inline-13.js?v=20261202-1',
    './scripts/inline-14.js?v=20261202-1',
    './scripts/inline-15.js?v=20261202-1',
    './scripts/inline-16.js?v=20261202-1',
    './scripts/inline-17.js?v=20261202-1',
    './scripts/inline-18.js?v=20261202-1',
    './scripts/inline-19.js?v=20261202-1',
    './scripts/inline-20.js?v=20261202-1',
    './scripts/inline-21.js?v=20261202-1',
    './scripts/inline-22.js?v=20261202-1',
    './scripts/journal-events.js?v=20261207-2',
    './scripts/feed-reminder-events.js?v=20261203-1',
    './scripts/settings-events.js?v=20261206-2',
    './scripts/qr-nfc-events.js?v=20261204-1',
    './app.css',
    './tailwind.generated.css',
    './icon-fallback.css?v=1',
    './manifest.webmanifest',
    './leaf-icon-v2.svg',
    './gronote-android-icon.svg?v=1',
    './GROnote%20Leaf%20Stamp%20Logo%20white.png',
    './Leaf-Stamp-Logo-Dark-Green.png',
    './Leaf%20Stamp%20Logo%20green.png?v=2',
    './GROnote%20Leaf%20Stamp%20Logo%20white.png?v=8',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-solid-900.woff2',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-solid-900.woff2',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-regular-400.woff2',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-regular-400.woff2',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-brands-400.woff2',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-brands-400.woff2',
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0',
    'https://unpkg.com/@supabase/supabase-js@2.120.0',
    'https://esm.sh/@supabase/supabase-js@2.120.0?bundle'
];

const isExpectedPublicLibraryContentType = (response, requestedUrl) => {
    if (!response || !response.headers) return false;
    const contentType = (response.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
    try {
        const pathname = new URL(requestedUrl, self.location.href).pathname.toLowerCase();
        if (pathname.endsWith('.css')) return contentType === 'text/css';
        if (pathname.endsWith('.woff2')) {
            return ['font/woff2', 'application/font-woff2', 'application/font-woff', 'application/octet-stream'].includes(contentType);
        }
        if (pathname.endsWith('.js') || pathname.includes('/supabase-js@')) {
            return ['application/javascript', 'text/javascript', 'application/ecmascript', 'text/ecmascript'].includes(contentType);
        }
        return false;
    } catch {
        return false;
    }
};

const isExpectedAppShellContentType = (response, requestedUrl) => {
    if (!response || !response.headers) return false;
    const contentType = (response.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
    try {
        const pathname = new URL(requestedUrl, self.location.href).pathname.toLowerCase();
        if (pathname.endsWith('.html') || pathname === '/') return contentType === 'text/html';
        if (pathname.endsWith('.js')) {
            return ['application/javascript', 'text/javascript', 'application/ecmascript', 'text/ecmascript'].includes(contentType);
        }
        if (pathname.endsWith('.css')) return contentType === 'text/css';
        if (pathname.endsWith('.svg')) return contentType === 'image/svg+xml';
        if (pathname.endsWith('.png')) return contentType === 'image/png';
        if (pathname.endsWith('.webmanifest')) return ['application/manifest+json', 'application/json'].includes(contentType);
        return false;
    } catch {
        return false;
    }
};

const hasUnsafeCacheHeaders = response => {
    if (!response || !response.headers) return true;
    const cacheControl = response.headers.get('Cache-Control') || '';
    if (/(?:^|,)\s*(?:private|no-store)\b/i.test(cacheControl)) return true;
    // Never retain responses selected by identity-bearing headers or setting a session cookie.
    if (response.headers.get('Set-Cookie')) return true;
    const vary = (response.headers.get('Vary') || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    return vary.includes('*') || vary.includes('cookie') || vary.includes('authorization');
};

const isSafeInstallResponse = (response, requestedUrl) => {
    if (!response || !(response.ok || response.type === 'opaque') || !response.url) return false;
    try {
        const requested = new URL(requestedUrl, self.location.href);
        const finalUrl = new URL(response.url);
        // Never cache a redirected response, even when the destination is otherwise trusted.
        if (requested.href !== finalUrl.href) return false;
        if (requested.origin !== self.location.origin && !isExpectedPublicLibraryContentType(response, requestedUrl)) return false;
        if (requested.origin === self.location.origin && !isExpectedAppShellContentType(response, requestedUrl)) return false;
        if (hasUnsafeCacheHeaders(response)) return false;
        if (requested.origin === self.location.origin && (!response.ok || response.type !== 'basic')) return false;
        return true;
    } catch {
        return false;
    }
};

const fetchWithoutRedirects = (request, options = {}) => fetch(request, { ...options, redirect: 'error' });

const openCacheSafely = async cacheName => {
    try {
        return await caches.open(cacheName);
    } catch {
        // Cache storage is optional: unavailable storage must not block network access or installation.
        return null;
    }
};

const matchCacheSafely = async (request, isSafe = () => true) => {
    try {
        // Read only this app's versioned cache; global caches.match() can return entries from unrelated or obsolete caches.
        const cache = await openCacheSafely(CACHE_NAME);
        if (!cache) return null;
        const cached = await cache.match(request);
        // Cache contents are untrusted until the same response policy used for network writes accepts them.
        return cached && isSafe(cached, request.url || request) ? cached : null;
    } catch {
        // Treat cache read failures as misses and allow the network path to continue.
        return null;
    }
};

const listCachesSafely = async () => {
    try {
        return await caches.keys();
    } catch {
        // Cache cleanup is optional and must never prevent the new worker from activating.
        return [];
    }
};

const deleteCacheSafely = async cacheName => {
    try {
        return await caches.delete(cacheName);
    } catch {
        // A stale cache can be cleaned up on a later activation.
        return false;
    }
};

const skipWaitingSafely = async () => {
    try {
        await self.skipWaiting();
        return true;
    } catch {
        // A failed early activation request should leave the installed worker waiting normally.
        return false;
    }
};

const claimClientsSafely = async () => {
    try {
        await self.clients.claim();
        return true;
    } catch {
        // The active worker remains usable; clients can be claimed on a later navigation.
        return false;
    }
};

self.addEventListener('install', event => {
    event.waitUntil((async () => {
        const cache = await openCacheSafely(CACHE_NAME);
        // Cache each resource independently so one unavailable CDN asset cannot block app installation.
        if (cache) await Promise.allSettled(APP_SHELL.map(async resource => {
            try {
                const request = new Request(resource, { mode: resource.startsWith('http') ? 'cors' : 'same-origin' });
                const response = await fetchWithoutRedirects(request, { signal: AbortSignal.timeout(APP_SHELL_FETCH_TIMEOUT_MS) });
                if (isSafeInstallResponse(response, resource)) {
                    await putCacheSafely(cache, request, response);
                }
            } catch (error) {
                // Continue caching the rest of the shell if a CDN request is temporarily unavailable.
            }
        }));
        await skipWaitingSafely();
    })());
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await listCachesSafely();
        await Promise.allSettled(keys
            .filter(key => (key.startsWith('sugar-bush-shell-') || key.startsWith('florascan-shell-') || key.startsWith('gronote-shell-')) && key !== CACHE_NAME)
            .map(key => deleteCacheSafely(key)));
        await claimClientsSafely();
    })());
});

const isSafeAppShellResponse = (response, requestedUrl) => {
    if (!response || !response.ok || response.type !== 'basic' || !response.url) return false;
    try {
        const requested = new URL(requestedUrl, self.location.href);
        const finalUrl = new URL(response.url);
        // Do not cache same-origin redirects under the original request URL.
        if (requested.origin !== self.location.origin || requested.href !== finalUrl.href) return false;
    } catch {
        return false;
    }
    if (!isExpectedAppShellContentType(response, requestedUrl)) return false;
    if (hasUnsafeCacheHeaders(response)) return false;
    return true;
};

const isSafePublicLibraryResponse = (response, requestedUrl) => {
    if (!response || response.status !== 200 || response.type !== 'cors' || !response.url) return false;
    try {
        const requested = new URL(requestedUrl);
        const finalUrl = new URL(response.url);
        // Only cache the exact approved CDN URL; never follow a redirect into the cache.
        if (requested.origin === self.location.origin || requested.href !== finalUrl.href) return false;
        if (!isExpectedPublicLibraryContentType(response, requestedUrl)) return false;
        if (hasUnsafeCacheHeaders(response)) return false;
        return true;
    } catch {
        return false;
    }
};

const putCacheSafely = async (cache, request, response) => {
    try {
        await cache.put(request, response);
        return true;
    } catch {
        // Cache storage is optional: quota, Vary and storage errors must not break a valid network response.
        return false;
    }
};

const isApprovedAppShellRequest = (candidate) => {
    try {
        const candidateUrl = new URL(candidate.url);
        if (candidateUrl.origin !== self.location.origin) return false;
        if (candidate.mode === 'navigate') {
            return !candidateUrl.search && (candidateUrl.pathname === '/' || candidateUrl.pathname === '/index.html');
        }
        return APP_SHELL.some(resource => {
            const approvedUrl = new URL(resource, self.location.href);
            return approvedUrl.origin === self.location.origin && approvedUrl.href === candidateUrl.href;
        });
    } catch {
        return false;
    }
};

self.addEventListener('fetch', event => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    const isAppOrigin = url.origin === self.location.origin;
    // Cache only the exact, reviewed third-party assets required by the app.
    // A hostname-wide allowlist would also cache arbitrary resources from those CDNs.
    const approvedPublicLibraryUrls = [
        'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css',
        'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-solid-900.woff2',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-solid-900.woff2',
        'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-regular-400.woff2',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-regular-400.woff2',
        'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/webfonts/fa-brands-400.woff2',
    'https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/webfonts/fa-brands-400.woff2',
        'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0',
        'https://unpkg.com/@supabase/supabase-js@2.120.0',
        'https://esm.sh/@supabase/supabase-js@2.120.0?bundle'
    ];
    const isPublicLibrary = approvedPublicLibraryUrls.includes(url.href);

    // Never cache Supabase API/auth/storage responses or other account-specific network data.
    if (!isAppOrigin && !isPublicLibrary) return;

    // Fetch/XHR requests have an empty destination. Let them pass through untouched:
    // they may contain account-specific data and are not part of the offline app shell.
    // Only navigations and browser-loaded static assets are eligible for shell caching.
    if (isAppOrigin && request.mode !== 'navigate' && request.destination === '') return;

    // Only cache exact same-origin app-shell resources; never cache query-bearing navigations.
    if (isAppOrigin && !isApprovedAppShellRequest(request)) return;

    // Always prefer the network for the app shell and same-origin files so a normal
    // refresh receives the latest deployed HTML, JavaScript and CSS. Use cache only offline.
    if (isAppOrigin) {
        event.respondWith((async () => {
            try {
                const response = await fetchWithoutRedirects(request, { cache: 'no-cache', signal: AbortSignal.timeout(APP_SHELL_FETCH_TIMEOUT_MS) });
                if (isSafeAppShellResponse(response, request.url)) {
                    const cache = await openCacheSafely(CACHE_NAME);
                    if (cache) await putCacheSafely(cache, request, response.clone());
                }
                return response;
            } catch (error) {
                return (await matchCacheSafely(request, isSafeAppShellResponse)) ||
                    (request.mode === 'navigate' ? await matchCacheSafely('./index.html', isSafeAppShellResponse) : null) ||
                    Response.error();
            }
        })());
        return;
    }

    // Public CDN libraries can use cache-first with background refresh.
    event.respondWith((async () => {
        const cached = await matchCacheSafely(request, isSafePublicLibraryResponse);
        if (cached) {
            fetchWithoutRedirects(request, { signal: AbortSignal.timeout(10000) }).then(async response => {
                if (isSafePublicLibraryResponse(response, request.url)) {
                    const cache = await openCacheSafely(CACHE_NAME);
                    if (cache) await putCacheSafely(cache, request, response.clone());
                }
            }).catch(() => {});
            return cached;
        }
        try {
            const response = await fetchWithoutRedirects(request, { signal: AbortSignal.timeout(10000) });
            if (isSafePublicLibraryResponse(response, request.url)) {
                const cache = await openCacheSafely(CACHE_NAME);
                if (cache) await putCacheSafely(cache, request, response.clone());
            }
            return response;
        } catch (error) {
            return Response.error();
        }
    })());
});
