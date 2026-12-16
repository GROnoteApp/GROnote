import assert from 'node:assert/strict';

const productionUrl = 'https://gronote.pages.dev/';
const response = await fetch(productionUrl, {
  method: 'GET',
  cache: 'no-store',
  redirect: 'error',
  signal: AbortSignal.timeout(10_000)
});

assert.equal(response.status, 200, 'Production homepage must return HTTP 200.');
assert.equal(response.url, productionUrl, 'Production homepage must not redirect.');
assert.ok((response.headers.get('content-type') || '').toLowerCase().startsWith('text/html'),
  'Production homepage must be served as HTML.');

const requiredHeaders = [
  ['strict-transport-security', value => value.split(';').some(part => {
    const [name, rawAge] = part.trim().split('=');
    return name?.toLowerCase() === 'max-age' && Number(rawAge) >= 31_536_000;
  })],
  ['x-content-type-options', value => value.toLowerCase() === 'nosniff'],
  ['x-frame-options', value => value.toUpperCase() === 'DENY'],
  ['cross-origin-resource-policy', value => value.toLowerCase() === 'same-origin'],
  ['cross-origin-opener-policy', value => value.toLowerCase() === 'same-origin'],
  ['referrer-policy', value => value.toLowerCase() === 'strict-origin-when-cross-origin'],
  ['x-permitted-cross-domain-policies', value => value.toLowerCase() === 'none'],
  ['x-dns-prefetch-control', value => value.toLowerCase() === 'off']
];

for (const [name, validate] of requiredHeaders) {
  const value = response.headers.get(name);
  assert.ok(value && validate(value), 'Production response header is missing or unsafe: ' + name);
}

const cspValue = response.headers.get('content-security-policy');
assert.ok(cspValue, 'Production Content-Security-Policy header is required.');
const csp = new Map();
for (const segment of cspValue.split(';')) {
  const tokens = segment.trim().split(' ').filter(Boolean);
  if (!tokens.length) continue;
  const directive = tokens.shift().toLowerCase();
  assert.ok(!csp.has(directive), 'Production CSP contains a duplicate directive: ' + directive);
  csp.set(directive, tokens);
}

const requiredCsp = {
  'default-src': ["'self'"],
  'base-uri': ["'self'"],
  'object-src': ["'none'"],
  'form-action': ["'self'"],
  'frame-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'script-src': ["'self'"],
  'worker-src': ["'self'", 'blob:'],
  'manifest-src': ["'self'"]
};
for (const [directive, values] of Object.entries(requiredCsp)) {
  const actual = csp.get(directive);
  assert.ok(actual && values.every(value => actual.includes(value)),
    'Production CSP directive is missing a required restriction: ' + directive);
}
for (const directive of ['script-src', 'style-src', 'font-src', 'img-src', 'connect-src', 'worker-src']) {
  for (const value of csp.get(directive) || []) {
    assert.ok(!['*', 'https:', 'http:', "'unsafe-eval'"].includes(value),
      'Production CSP contains an overly broad or unsafe source in ' + directive);
    if (directive === 'script-src') {
      assert.notEqual(value, "'unsafe-inline'",
        'Production CSP must not allow inline scripts.');
    }
  }
}
assert.ok(csp.has('upgrade-insecure-requests'),
  'Production CSP must upgrade insecure requests.');

const expectedPermissions = 'camera=(self), geolocation=(self), microphone=(), clipboard-read=(), clipboard-write=(self), accelerometer=(), ambient-light-sensor=(), autoplay=(), battery=(), bluetooth=(), browsing-topics=(), display-capture=(), encrypted-media=(), gamepad=(), gyroscope=(), hid=(), idle-detection=(), magnetometer=(), midi=(), payment=(), screen-wake-lock=(), serial=(), speaker-selection=(), usb=(), xr-spatial-tracking=()';
const actualPermissions = (response.headers.get('permissions-policy') || '')
  .split(',')
  .map(value => value.trim())
  .join(', ');
assert.equal(actualPermissions, expectedPermissions,
  'Production Permissions-Policy must exactly match the reviewed least-privilege allowlist.');

console.log('Live production security headers passed: HSTS, MIME sniffing, framing, cross-origin isolation, referrer policy, CSP and Permissions-Policy.');
