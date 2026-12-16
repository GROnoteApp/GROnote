import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');

assert.match(source, /const APP_SHELL_FETCH_TIMEOUT_MS = 10_000;/,
  "Every app-shell install fetch must use a bounded timeout.");
assert.match(source, /fetchWithoutRedirects\(request, \{ signal: AbortSignal\.timeout\(APP_SHELL_FETCH_TIMEOUT_MS\) \}\)/,
  "Same-origin and CDN install requests must share the bounded fetch timeout.");

const listeners = new Map();
const self = {
  location: { href: 'https://gronote.pages.dev/', origin: 'https://gronote.pages.dev' },
  addEventListener: (name, callback) => listeners.set(name, callback),
  skipWaiting: async () => {},
  clients: { claim: async () => {} }
};
const cacheStorage = { open: async () => ({ name: 'test-cache', match: async () => ({ cached: true }) }) };
const fetchCalls = [];
let fetchImplementation = async (request, options = {}) => { fetchCalls.push({ request, options }); return { ok: true }; };
const context = { self, URL, Request, Response, AbortSignal, console, caches: cacheStorage, fetch: (...args) => fetchImplementation(...args) };
vm.runInNewContext(source + '\n;globalThis.policy = { isExpectedAppShellContentType, isExpectedPublicLibraryContentType, isSafeInstallResponse, isSafeAppShellResponse, isSafePublicLibraryResponse, hasUnsafeCacheHeaders, putCacheSafely, openCacheSafely, matchCacheSafely, listCachesSafely, deleteCacheSafely, claimClientsSafely, skipWaitingSafely, fetchWithoutRedirects, isApprovedAppShellRequest };', context);
const policy = context.policy;

const response = (url, type, options = {}) => ({
  ok: options.ok ?? true,
  status: options.status ?? 200,
  type: options.type ?? 'basic',
  url,
  headers: new Map(Object.entries({ 'Content-Type': type, ...(options.headers || {}) })),
});
const headerResponse = (url, type, options) => {
  const value = response(url, type, options);
  value.headers.get = name => value.headers.getValue?.(name) ?? value.headers.get(name);
  const entries = new Map(Object.entries({ 'Content-Type': type, ...(options?.headers || {}) }));
  value.headers = { get: name => entries.get(name) ?? null };
  value.clone = () => value;
  return value;
};
await policy.fetchWithoutRedirects('/index.html', { cache: 'no-cache', redirect: 'follow' });
assert.equal(fetchCalls.at(-1).options.redirect, 'error');
assert.equal(fetchCalls.at(-1).options.cache, 'no-cache');
await policy.fetchWithoutRedirects('https://cdnjs.cloudflare.com/library.css', { signal: AbortSignal.timeout(10000) });
assert.equal(fetchCalls.at(-1).options.redirect, 'error');

const origin = self.location.origin;
const html = headerResponse(origin + '/index.html', 'text/html; charset=utf-8');
const js = headerResponse(origin + '/app.js', 'application/javascript');
const css = headerResponse(origin + '/app.css', 'text/css');
const svg = headerResponse(origin + '/leaf-icon-v2.svg', 'image/svg+xml');
const manifest = headerResponse(origin + '/manifest.webmanifest', 'application/manifest+json');

assert.equal(policy.isExpectedAppShellContentType(html, './index.html'), true);
assert.equal(policy.isExpectedAppShellContentType(js, './app.js'), true);
assert.equal(policy.isExpectedAppShellContentType(css, './app.css'), true);
assert.equal(policy.isExpectedAppShellContentType(svg, './leaf-icon-v2.svg'), true);
assert.equal(policy.isExpectedAppShellContentType(manifest, './manifest.webmanifest'), true);
assert.equal(policy.isExpectedAppShellContentType(headerResponse(origin + '/app.js', 'text/html'), './app.js'), false);
assert.equal(policy.isExpectedAppShellContentType(headerResponse(origin + '/unknown.bin', 'application/octet-stream'), './unknown.bin'), false);
assert.equal(policy.isExpectedPublicLibraryContentType(headerResponse('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css', 'text/css'), 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'), true);
assert.equal(policy.isExpectedPublicLibraryContentType(headerResponse('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css', 'text/html'), 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css'), false);

assert.equal(policy.isSafeInstallResponse(html, './index.html'), true);
assert.equal(policy.isSafeInstallResponse(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Cache-Control': 'private, max-age=60' } }), './index.html'), false);
assert.equal(policy.isSafeInstallResponse(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Cache-Control': 'no-store' } }), './index.html'), false);
assert.equal(policy.hasUnsafeCacheHeaders(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Vary': 'Cookie' } })), true);
assert.equal(policy.hasUnsafeCacheHeaders(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Vary': 'Authorization' } })), true);
assert.equal(policy.hasUnsafeCacheHeaders(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Vary': 'Accept-Encoding' } })), false);
assert.equal(policy.hasUnsafeCacheHeaders(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Vary': '*' } })), true);
assert.equal(policy.hasUnsafeCacheHeaders(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Set-Cookie': 'session=private' } })), true);
assert.equal(policy.isSafeInstallResponse(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Vary': 'Cookie' } }), './index.html'), false);
assert.equal(policy.isSafeInstallResponse(headerResponse(origin + '/app.js', 'application/javascript', { headers: { 'Vary': 'Authorization' } }), './app.js'), false);
assert.equal(policy.isSafeAppShellResponse(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Vary': 'Cookie' } }), origin + '/index.html'), false);
assert.equal(policy.isSafeAppShellResponse(headerResponse(origin + '/app.js', 'application/javascript', { headers: { 'Set-Cookie': 'session=private' } }), origin + '/app.js'), false);

assert.equal(policy.isSafeInstallResponse(headerResponse(origin + '/redirected.html', 'text/html'), './index.html'), false);
assert.equal(policy.isSafeInstallResponse(headerResponse(origin + '/app.js', 'text/html'), './app.js'), false);
assert.equal(policy.isSafeAppShellResponse(html, origin + '/index.html'), true);
assert.equal(policy.isSafeAppShellResponse(headerResponse(origin + '/redirected.html', 'text/html'), origin + '/index.html'), false);
assert.equal(policy.isSafeAppShellResponse(headerResponse(origin + '/index.html?token=secret', 'text/html'), origin + '/index.html'), false);
assert.equal(policy.isSafeAppShellResponse(headerResponse(origin + '/index.html', 'text/html', { headers: { 'Cache-Control': 'private' } }), origin + '/index.html'), false);
assert.equal(policy.isSafeAppShellResponse(headerResponse(origin + '/app.js', 'text/html'), origin + '/app.js'), false);

const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css';
assert.equal(policy.isSafePublicLibraryResponse(headerResponse(cdn, 'text/css', { type: 'cors' }), cdn), true);
assert.equal(policy.isSafePublicLibraryResponse(headerResponse(cdn, 'text/css', { type: 'cors', headers: { 'Cache-Control': 'no-store' } }), cdn), false);
assert.equal(policy.isSafePublicLibraryResponse(headerResponse(cdn, 'text/css', { type: 'cors' }), cdn + '?unexpected=1'), false);

assert.equal(policy.isApprovedAppShellRequest({ url: origin + '/index.html', mode: 'navigate' }), true);
assert.equal(policy.isApprovedAppShellRequest({ url: origin + '/index.html?token=secret', mode: 'navigate' }), false);
assert.equal(policy.isApprovedAppShellRequest({ url: origin + '/app.js?v=20261209-1', mode: 'no-cors' }), true);
assert.equal(policy.isApprovedAppShellRequest({ url: origin + '/private-data.json', mode: 'no-cors' }), false);

assert.equal(await policy.skipWaitingSafely(), true);
self.skipWaiting = async () => { throw new Error('Skip waiting unavailable'); };
assert.equal(await policy.skipWaitingSafely(), false);

const successfulCacheOpen = await policy.openCacheSafely('test-cache');
assert.equal(successfulCacheOpen.name, 'test-cache');
cacheStorage.open = async () => { throw new Error('Storage unavailable'); };
assert.equal(await policy.openCacheSafely('test-cache'), null);
cacheStorage.open = async () => ({ name: 'test-cache', match: async () => ({ cached: true }) });
const successfulCacheRead = await policy.matchCacheSafely('/index.html');
assert.equal(successfulCacheRead.cached, true);
assert.equal((await policy.matchCacheSafely('/index.html', cached => cached.cached === true))?.cached, true);
assert.equal(await policy.matchCacheSafely('/index.html', () => false), null);
cacheStorage.open = async () => ({ match: async () => { throw new Error('Storage unavailable'); } });
assert.equal(await policy.matchCacheSafely('/index.html'), null);
cacheStorage.keys = async () => ['gronote-shell-old', 'unrelated-cache'];
assert.deepEqual(Array.from(await policy.listCachesSafely()), ['gronote-shell-old', 'unrelated-cache']);
cacheStorage.keys = async () => { throw new Error('Storage unavailable'); };
assert.deepEqual(Array.from(await policy.listCachesSafely()), []);
cacheStorage.delete = async name => name === 'gronote-shell-old';
assert.equal(await policy.deleteCacheSafely('gronote-shell-old'), true);
cacheStorage.delete = async () => { throw new Error('Storage unavailable'); };
assert.equal(await policy.deleteCacheSafely('gronote-shell-old'), false);
assert.equal(await policy.claimClientsSafely(), true);
self.clients.claim = async () => { throw new Error('Client claim unavailable'); };
assert.equal(await policy.claimClientsSafely(), false);

const successfulCacheWrite = await policy.putCacheSafely({ put: async () => {} }, {}, {});
assert.equal(successfulCacheWrite, true);
const failedCacheWrite = await policy.putCacheSafely({ put: async () => { throw new Error('QuotaExceededError'); } }, {}, {});
assert.equal(failedCacheWrite, false);


// Exercise the registered fetch handler, not only its helper predicates. This
// protects the boundary between public app-shell assets and private API traffic.
let interceptedResponse = null;
const dispatchFetch = request => {
  interceptedResponse = null;
  listeners.get('fetch')({
    request,
    respondWith: promise => { interceptedResponse = promise; }
  });
  return interceptedResponse;
};
const request = (url, options = {}) => ({
  url,
  method: options.method || 'GET',
  mode: options.mode || 'cors',
  destination: options.destination || ''
});

assert.equal(await dispatchFetch(request(origin + '/private-data.json', { destination: 'script' })), null);
assert.equal(await dispatchFetch(request('https://symklyxbcztdsmktvhgj.supabase.co/rest/v1/plants')), null);
assert.equal(await dispatchFetch(request(origin + '/rest/v1/plants')), null);
assert.equal(await dispatchFetch(request(origin + '/app.js', { method: 'POST', destination: 'script', mode: 'no-cors' })), null);
assert.equal(await dispatchFetch(request(origin + '/index.html?access_token=secret', { mode: 'navigate' })), null);

fetchImplementation = async (fetchRequest, options = {}) => {
  fetchCalls.push({ request: fetchRequest, options });
  const fetchUrl = typeof fetchRequest === 'string' ? fetchRequest : fetchRequest.url;
  const isCdn = fetchUrl.startsWith('https://cdnjs.cloudflare.com/');
  return headerResponse(fetchUrl, isCdn ? 'text/css' : 'application/javascript', {
    type: isCdn ? 'cors' : 'basic'
  });
};
const appShellFetch = dispatchFetch(request(origin + '/app.js?v=20261209-1', { destination: 'script', mode: 'no-cors' }));
assert.equal(typeof appShellFetch?.then, 'function');
const appShellNetworkResponse = await appShellFetch;
assert.equal(appShellNetworkResponse.url, origin + '/app.js?v=20261209-1');
assert.equal(fetchCalls.at(-1).options.redirect, 'error');
assert.equal(fetchCalls.at(-1).options.signal instanceof AbortSignal, true);

// A timed-out same-origin app-shell request must promptly use only a response
// that passes the same cache-safety policy as a successful network response.
const timedOutAssetUrl = origin + '/app.js?v=20261209-1';
const safeCachedAsset = headerResponse(timedOutAssetUrl, 'application/javascript');
cacheStorage.open = async () => ({ match: async requested => requested.url === timedOutAssetUrl ? safeCachedAsset : null });
fetchImplementation = async (fetchRequest, options = {}) => {
  fetchCalls.push({ request: fetchRequest, options });
  throw new DOMException('The operation was aborted', 'TimeoutError');
};
const timedOutAppShellFetch = dispatchFetch(request(timedOutAssetUrl, { destination: 'script', mode: 'no-cors' }));
const timedOutAppShellResponse = await timedOutAppShellFetch;
assert.equal(timedOutAppShellResponse.url, timedOutAssetUrl);
assert.equal(fetchCalls.at(-1).options.signal instanceof AbortSignal, true);

// If the offline cache misses, the worker must fail closed instead of returning
// an unrelated, stale, or otherwise unvalidated response.
cacheStorage.open = async () => ({ match: async () => null });
const timedOutCacheMiss = dispatchFetch(request(timedOutAssetUrl, { destination: 'script', mode: 'no-cors' }));
const timedOutCacheMissResponse = await timedOutCacheMiss;
assert.equal(timedOutCacheMissResponse.type, 'error');

fetchImplementation = async (fetchRequest, options = {}) => {
  fetchCalls.push({ request: fetchRequest, options });
  const fetchUrl = typeof fetchRequest === 'string' ? fetchRequest : fetchRequest.url;
  const isCdn = fetchUrl.startsWith('https://cdnjs.cloudflare.com/');
  return headerResponse(fetchUrl, isCdn ? 'text/css' : 'application/javascript', {
    type: isCdn ? 'cors' : 'basic'
  });
};

const publicLibraryFetch = dispatchFetch(request('https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css', { destination: 'style', mode: 'no-cors' }));
assert.equal(typeof publicLibraryFetch?.then, 'function');
const publicLibraryNetworkResponse = await publicLibraryFetch;
assert.equal(publicLibraryNetworkResponse.type, 'cors');
assert.equal(fetchCalls.at(-1).options.redirect, 'error');
console.log('Service worker cache policy tests passed, including timeout fallback and fail-closed cache-miss coverage.');
