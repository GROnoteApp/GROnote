import fs from 'node:fs';

const migrationPath = new URL('../supabase/migrations/20261208150000_harden_edge_rate_limit_argument_bounds.sql', import.meta.url);
const sql = fs.readFileSync(migrationPath, 'utf8');
const normalized = sql.replace(/\s+/g, ' ');
const requirements = [
  ['reject null and undersized rate-limit keys', /p_key is null or pg_catalog\.length\(p_key\) < 8/],
  ['cap rate-limit keys at 128 characters', /pg_catalog\.length\(p_key\) > 128/],
  ['reject null attempt limits and bound attempts to 1..10000', /p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 10000/],
  ['reject null windows and bound windows to 1..86400 seconds', /p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400/],
  ['retain a fixed empty search_path on the SECURITY DEFINER function', /security definer set search_path = ''/],
  ['retain atomic upsert-based rate-limit accounting', /on conflict \(rate_key\) do update/],
  ['revoke execution from public client roles', /revoke all on function public\.consume_edge_rate_limit\(text, integer, integer\) from public, anon, authenticated/],
  ['grant execution only to service_role', /grant execute on function public\.consume_edge_rate_limit\(text, integer, integer\) to service_role/]
];

const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push('Rate-limit migration must ' + label + '.');
}

const argumentCases = [
  { key: null, attempts: 8, window: 900, valid: false },
  { key: 'short', attempts: 8, window: 900, valid: false },
  { key: 'x'.repeat(129), attempts: 8, window: 900, valid: false },
  { key: 'login-user:valid', attempts: null, window: 900, valid: false },
  { key: 'login-user:valid', attempts: 0, window: 900, valid: false },
  { key: 'login-user:valid', attempts: 10001, window: 900, valid: false },
  { key: 'login-user:valid', attempts: 8, window: null, valid: false },
  { key: 'login-user:valid', attempts: 8, window: 0, valid: false },
  { key: 'login-user:valid', attempts: 8, window: 86401, valid: false },
  { key: 'login-user:valid', attempts: 8, window: 900, valid: true }
];
const isValidArguments = test =>
  typeof test.key === 'string' && test.key.length >= 8 && test.key.length <= 128 &&
  Number.isInteger(test.attempts) && test.attempts >= 1 && test.attempts <= 10000 &&
  Number.isInteger(test.window) && test.window >= 1 && test.window <= 86400;

for (const test of argumentCases) {
  if (isValidArguments(test) !== test.valid) {
    failures.push('Rate-limit argument allow/deny boundary self-test failed.');
    break;
  }
}

console.log('GROnote edge rate-limit argument audit');
console.log('  SQL security and bounds requirements checked: ' + requirements.length);
console.log('  Rate-limit argument allow/deny boundary cases: ' + argumentCases.length);

if (failures.length) {
  console.error('Rate-limit audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Rate-limit argument audit passed.');
}
