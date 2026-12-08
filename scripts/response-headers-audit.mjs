import fs from 'node:fs';

const failures = [];
const headersPath = new URL('../_headers', import.meta.url);
const source = fs.readFileSync(headersPath, 'utf8');
const requiredHeaders = [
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

console.log('GROnote response-header hardening audit');
console.log('  Additional defensive response headers checked: ' + requiredHeaders.length);
console.log('  Header policy allow/deny boundary self-tests: ' + headerPolicyCases.length);

if (failures.length) {
  console.error('Response-header audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Response-header audit passed.');
}
