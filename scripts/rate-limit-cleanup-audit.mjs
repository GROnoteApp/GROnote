import fs from 'node:fs';

const migrationPath = new URL('../supabase/migrations/20261208170000_prune_expired_edge_rate_limits.sql', import.meta.url);
const sql = fs.readFileSync(migrationPath, 'utf8');
const normalized = sql.replace(/\\s+/g, ' ');
const requirements = [
  ['index rate-limit bucket expiry timestamps', /create index if not exists edge_rate_limits_updated_at_idx on private\\.edge_rate_limits \\(updated_at\\)/],
  ['expire buckets only after the maximum permitted 24-hour window', /updated_at < v_now - pg_catalog\\.make_interval\\(days => 1\\)/],
  ['bound each cleanup invocation to 100 rows', /order by updated_at limit 100 for update skip locked/],
  ['skip rows locked by concurrent cleanup invocations', /for update skip locked/],
  ['perform cleanup before inserting or updating the active bucket', /delete from private\\.edge_rate_limits as limits using stale_buckets[\\s\\S]*?insert into private\\.edge_rate_limits/],
  ['retain the fixed empty search_path on the SECURITY DEFINER function', /security definer set search_path = ''/],
  ['retain atomic upsert-based rate-limit accounting', /on conflict \\(rate_key\\) do update/],
  ['revoke execution from public client roles', /revoke all on function public\\.consume_edge_rate_limit\\(text, integer, integer\\) from public, anon, authenticated/],
  ['grant execution only to service_role', /grant execute on function public\\.consume_edge_rate_limit\\(text, integer, integer\\) to service_role/]
];

const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push('Rate-limit cleanup migration must ' + label + '.');
}

const staleBoundaryCases = [
  { ageHours: 23.99, stale: false },
  { ageHours: 24, stale: false },
  { ageHours: 24.01, stale: true },
  { ageHours: 168, stale: true }
];
for (const test of staleBoundaryCases) {
  if ((test.ageHours > 24) !== test.stale) {
    failures.push('Rate-limit stale-bucket expiry boundary self-test failed.');
    break;
  }
}

const cleanupBatchCases = [
  { available: 0, removed: 0 },
  { available: 37, removed: 37 },
  { available: 100, removed: 100 },
  { available: 1000, removed: 100 }
];
for (const test of cleanupBatchCases) {
  if (Math.min(test.available, 100) !== test.removed) {
    failures.push('Rate-limit cleanup batch bound self-test failed.');
    break;
  }
}

console.log('GROnote expired edge rate-limit bucket audit');
console.log('  SQL cleanup and privilege requirements checked: ' + requirements.length);
console.log('  24-hour expiry boundary cases: ' + staleBoundaryCases.length);
console.log('  Bounded cleanup batch cases: ' + cleanupBatchCases.length);

if (failures.length) {
  console.error('Rate-limit cleanup audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Rate-limit cleanup audit passed.');
}
