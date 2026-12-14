import fs from 'node:fs';

const failures = [];
const headersPath = new URL('../_headers', import.meta.url);
const source = fs.readFileSync(headersPath, 'utf8');
const requiredHeaders = [
  ['Strict-Transport-Security', 'max-age=31536000'],
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Origin-Agent-Cluster', '?1'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ['X-Permitted-Cross-Domain-Policies', 'none'],
  ['X-DNS-Prefetch-Control', 'off']
];

for (const [name, expected] of requiredHeaders) {
  const matches = [...source.matchAll(new RegExp('^\\s*' + name + ':\\s*(.*?)\\s*$', 'gmi'))];
  if (matches.length !== 1 || matches[0][1] !== expected) {
    failures.push(name + ' must be present exactly once with value "' + expected + '".');
  }
}

const headerPolicyCases = [
  { name: 'Strict-Transport-Security', value: 'max-age=31536000', allowed: true },
  { name: 'Strict-Transport-Security', value: 'max-age=0', allowed: false },
  { name: 'X-Content-Type-Options', value: 'nosniff', allowed: true },
  { name: 'X-Content-Type-Options', value: 'sniff', allowed: false },
  { name: 'X-Frame-Options', value: 'DENY', allowed: true },
  { name: 'X-Frame-Options', value: 'SAMEORIGIN', allowed: false },
  { name: 'Cross-Origin-Resource-Policy', value: 'same-origin', allowed: true },
  { name: 'Cross-Origin-Resource-Policy', value: 'cross-origin', allowed: false },
  { name: 'Cross-Origin-Opener-Policy', value: 'same-origin', allowed: true },
  { name: 'Cross-Origin-Opener-Policy', value: 'unsafe-none', allowed: false },
  { name: 'Origin-Agent-Cluster', value: '?1', allowed: true },
  { name: 'Origin-Agent-Cluster', value: '?0', allowed: false },
  { name: 'Referrer-Policy', value: 'strict-origin-when-cross-origin', allowed: true },
  { name: 'Referrer-Policy', value: 'unsafe-url', allowed: false },
  { name: 'X-Permitted-Cross-Domain-Policies', value: 'none', allowed: true },
  { name: 'X-Permitted-Cross-Domain-Policies', value: 'all', allowed: false },
  { name: 'X-DNS-Prefetch-Control', value: 'off', allowed: true },
  { name: 'X-DNS-Prefetch-Control', value: 'on', allowed: false }
];
const expectedHeaderPolicies = new Map(requiredHeaders);
const isExpectedPolicy = test => expectedHeaderPolicies.get(test.name) === test.value;

for (const test of headerPolicyCases) {
  if (isExpectedPolicy(test) !== test.allowed) {
    failures.push('Response-header policy allow/deny self-test failed.');
    break;
  }
}

// Keep the deployed CSP's security boundaries from silently weakening.
// Inline styles remain an explicitly documented compatibility exception:
// the current app contains inline style attributes and runtime style updates.
const cspMatches = [...source.matchAll(/^\s*Content-Security-Policy:\s*(.*?)\s*$/gmi)];

// The application also declares CSP in a meta element for browser contexts
// where the hosting response-header policy is not available. Keep both policies
// identical so they cannot silently drift and create inconsistent protection.
const htmlPath = new URL('../index.html', import.meta.url);
const htmlSource = fs.readFileSync(htmlPath, 'utf8');
const cspMetaTags = [...htmlSource.matchAll(/<meta\b[^>]*>/gi)]
  .map(match => match[0])
  .filter(tag => /\bhttp-equiv\s*=\s*["']Content-Security-Policy["']/i.test(tag));
if (cspMetaTags.length !== 1) {
  failures.push('index.html must contain exactly one Content-Security-Policy meta element.');
} else {
  const metaContent = cspMetaTags[0].match(/\bcontent\s*=\s*(["'])(.*?)\1/i);
  if (!metaContent) {
    failures.push('The Content-Security-Policy meta element must have a content value.');
  } else if (cspMatches.length === 1 && metaContent[2] !== cspMatches[0][1]) {
    failures.push('The index.html CSP meta policy must exactly match the _headers CSP policy.');
  }
}

if (cspMatches.length !== 1) {
  failures.push('Content-Security-Policy must be present exactly once.');
}

const parseCsp = value => {
  const directives = new Map();
  for (const segment of value.split(';')) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const name = tokens.shift().toLowerCase();
    if (directives.has(name)) {
      failures.push('Content-Security-Policy contains duplicate "' + name + '" directives.');
      continue;
    }
    directives.set(name, tokens);
  }
  return directives;
};

const csp = cspMatches.length === 1 ? parseCsp(cspMatches[0][1]) : new Map();
const requiredCspValues = {
  'default-src': ["'self'"],
  'base-uri': ["'self'"],
  'object-src': ["'none'"],
  'form-action': ["'self'"],
  'frame-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'script-src': ["'self'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  'worker-src': ["'self'", 'blob:'],
  'manifest-src': ["'self'"]
};

for (const [directive, requiredValues] of Object.entries(requiredCspValues)) {
  const actual = csp.get(directive);
  if (!actual || requiredValues.some(value => !actual.includes(value))) {
    failures.push('CSP "' + directive + '" must include: ' + requiredValues.join(' ') + '.');
  }
}

// Pin every permitted CSP source to the application's reviewed dependency list.
// Any new external origin or directive must be reviewed deliberately in this audit.
const allowedCspSources = {
  'default-src': ["'self'"],
  'base-uri': ["'self'"],
  'object-src': ["'none'"],
  'form-action': ["'self'"],
  'frame-src': ["'none'"],
  'frame-ancestors': ["'none'"],
  'script-src': ["'self'", 'https://cdn.jsdelivr.net', 'https://unpkg.com', 'https://esm.sh'],
  'style-src': ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
  'font-src': ["'self'", 'data:', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
  'img-src': ["'self'", 'data:', 'blob:', 'https://symklyxbcztdsmktvhgj.supabase.co', 'https://raw.githubusercontent.com', 'https://commons.wikimedia.org', 'https://upload.wikimedia.org'],
  'connect-src': ["'self'", 'https://symklyxbcztdsmktvhgj.supabase.co', 'wss://symklyxbcztdsmktvhgj.supabase.co', 'https://api.open-meteo.com', 'https://api.postcodes.io', 'https://api.github.com', 'https://api.pwnedpasswords.com'],
  'worker-src': ["'self'", 'blob:'],
  'manifest-src': ["'self'"],
  'upgrade-insecure-requests': []
};

for (const directive of csp.keys()) {
  if (!Object.hasOwn(allowedCspSources, directive)) {
    failures.push('CSP contains an unreviewed directive: ' + directive + '.');
  }
}

for (const [directive, allowedValues] of Object.entries(allowedCspSources)) {
  const actualValues = csp.get(directive);
  if (!actualValues) {
    failures.push('CSP is missing reviewed directive: ' + directive + '.');
    continue;
  }
  for (const value of actualValues) {
    if (!allowedValues.includes(value)) {
      failures.push('CSP "' + directive + '" contains an unreviewed source: ' + value + '.');
    }
  }
}

if (!csp.has('upgrade-insecure-requests')) {
  failures.push('CSP must include upgrade-insecure-requests.');
}

for (const directive of ['script-src', 'style-src', 'img-src', 'connect-src', 'font-src', 'worker-src']) {
  for (const token of csp.get(directive) || []) {
    if (token === '*' || token === 'https:' || token === 'http:' || token === "'unsafe-eval'") {
      failures.push('CSP "' + directive + '" contains an overly broad or unsafe source: ' + token + '.');
    }
    if (token === "'unsafe-inline'" && directive !== 'style-src') {
      failures.push('CSP "' + directive + '" must not allow unsafe-inline.');
    }
  }
}

// These are deliberately separate source allowlists. A broad https: source is
// prohibited above; external hosts must remain individually named.
const scriptSources = csp.get('script-src') || [];
if (scriptSources.some(token => token === 'https://*' || token.startsWith('*.'))) {
  failures.push('CSP script-src must not use wildcard hosts.');
}

console.log('GROnote response-header hardening audit');
console.log('  Additional defensive response headers checked: ' + requiredHeaders.length);
console.log('  Header policy allow/deny boundary self-tests: ' + headerPolicyCases.length);
console.log('  CSP directives and source-policy boundaries checked: ' + Object.keys(requiredCspValues).length);

// Permissions Policy is a strict allowlist. Check every directive and value,
// not merely the presence of a few required entries: an added capability must
// receive an explicit review before it can pass CI.
const permissionsPolicyMatches = [...source.matchAll(/^\s*Permissions-Policy:\s*(.*?)\s*$/gmi)];
const expectedPermissions = new Map([
  ['camera', ['self']],
  ['geolocation', ['self']],
  ['microphone', []],
  ['clipboard-read', []],
  ['clipboard-write', ['self']],
  ['accelerometer', []],
  ['ambient-light-sensor', []],
  ['autoplay', []],
  ['battery', []],
  ['bluetooth', []],
  ['browsing-topics', []],
  ['display-capture', []],
  ['encrypted-media', []],
  ['gamepad', []],
  ['gyroscope', []],
  ['hid', []],
  ['idle-detection', []],
  ['magnetometer', []],
  ['midi', []],
  ['payment', []],
  ['screen-wake-lock', []],
  ['serial', []],
  ['speaker-selection', []],
  ['usb', []],
  ['xr-spatial-tracking', []]
]);

const parsePermissionsPolicy = value => {
  const directives = new Map();
  for (const item of value.split(',')) {
    const match = item.trim().match(/^([a-z][a-z0-9-]*)=\(([^)]*)\)$/);
    if (!match || directives.has(match[1])) return null;
    const allowlist = match[2].trim() ? match[2].trim().split(/\s+/) : [];
    if (allowlist.some(entry => entry !== 'self')) return null;
    directives.set(match[1], allowlist);
  }
  return directives;
};

const matchesExpectedPermissions = value => {
  const actual = parsePermissionsPolicy(value);
  if (!actual || actual.size !== expectedPermissions.size) return false;
  for (const [directive, expected] of expectedPermissions) {
    const received = actual.get(directive);
    if (!received || received.length !== expected.length ||
        expected.some((entry, index) => received[index] !== entry)) return false;
  }
  return true;
};

if (permissionsPolicyMatches.length !== 1 ||
    !matchesExpectedPermissions(permissionsPolicyMatches[0][1])) {
  failures.push('Permissions-Policy must exactly match the reviewed directive allowlist and values.');
}

const permissionsPolicyCases = [
  { value: 'camera=(self), geolocation=(self), microphone=()', allowed: false },
  { value: 'camera=(self), geolocation=(self), microphone=(), payment=(self)', allowed: false },
  { value: 'camera=(), geolocation=(self), microphone=()', allowed: false },
  { value: 'camera=(self), camera=(), geolocation=(self)', allowed: false },
  { value: 'camera=(self), geolocation=(self), microphone=(), clipboard-read=()', allowed: false },
  { value: 'camera=(self), geolocation=(self), microphone=(), clipboard-read=(), clipboard-write=(self), accelerometer=(), ambient-light-sensor=(), autoplay=(), battery=(), bluetooth=(), browsing-topics=(), display-capture=(), encrypted-media=(), gamepad=(), gyroscope=(), hid=(), idle-detection=(), magnetometer=(), midi=(), payment=(), screen-wake-lock=(), serial=(), speaker-selection=(), usb=(), xr-spatial-tracking=()', allowed: true }
];

for (const test of permissionsPolicyCases) {
  if (matchesExpectedPermissions(test.value) !== test.allowed) {
    failures.push('Permissions-Policy allow/deny boundary self-test failed.');
    break;
  }
}
console.log('  Permissions Policy allow/deny boundary self-tests: ' + permissionsPolicyCases.length);

if (failures.length) {
  console.error('Response-header audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Response-header audit passed.');
}
