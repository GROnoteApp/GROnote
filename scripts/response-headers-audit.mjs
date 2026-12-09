import fs from 'node:fs';

const failures = [];
const headersPath = new URL('../_headers', import.meta.url);
const source = fs.readFileSync(headersPath, 'utf8');
const requiredHeaders = [
  ['X-Permitted-Cross-Domain-Policies', 'none'],
  ['X-DNS-Prefetch-Control', 'off']
];

for (const [name, expected] of requiredHeaders) {
  const matches = [...source.matchAll(new RegExp('^\\\\s*' + name + ':\\\\s*(.*?)\\\\s*$', 'gmi'))];
  if (matches.length !== 1 || matches[0][1] !== expected) {
    failures.push(name + ' must be present exactly once with value "' + expected + '".');
  }
}

const headerPolicyCases = [
  { name: 'X-Permitted-Cross-Domain-Policies', value: 'none', allowed: true },
  { name: 'X-Permitted-Cross-Domain-Policies', value: 'all', allowed: false },
  { name: 'X-DNS-Prefetch-Control', value: 'off', allowed: true },
  { name: 'X-DNS-Prefetch-Control', value: 'on', allowed: false }
];
const isExpectedPolicy = test =>
  (test.name === 'X-Permitted-Cross-Domain-Policies' && test.value === 'none') ||
  (test.name === 'X-DNS-Prefetch-Control' && test.value === 'off');

for (const test of headerPolicyCases) {
  if (isExpectedPolicy(test) !== test.allowed) {
    failures.push('Response-header policy allow/deny self-test failed.');
    break;
  }
}

// Keep the deployed CSP's security boundaries from silently weakening.
// Inline styles remain an explicitly documented compatibility exception:
// the current app contains inline style attributes and runtime style updates.
const cspMatches = [...source.matchAll(/^\\s*Content-Security-Policy:\\s*(.*?)\\s*$/gmi)];
if (cspMatches.length !== 1) {
  failures.push('Content-Security-Policy must be present exactly once.');
}

const parseCsp = value => {
  const directives = new Map();
  for (const segment of value.split(';')) {
    const tokens = segment.trim().split(/\\s+/).filter(Boolean);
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

if (failures.length) {
  console.error('Response-header audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Response-header audit passed.');
}
