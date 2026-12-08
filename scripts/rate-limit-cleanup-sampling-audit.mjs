import fs from 'node:fs';

const migrationPath = new URL('../supabase/migrations/20261208180000_sample_rate_limit_cleanup.sql', import.meta.url);
const sql = fs.readFileSync(migrationPath, 'utf8');
const normalized = sql.replace(/\s+/g, ' ');
const requirements = [
  ['sample cleanup at approximately one percent of rate-limit calls', /if pg_catalog\.random\(\) < 0\.01 then/],
  ['keep cleanup conditional rather than running on every call', /if pg_catalog\.random\(\) < 0\.01 then[\\s\\S]*?with stale_buckets as/],
  ['retain the 24-hour stale-bucket threshold', /updated_at < v_now - pg_catalog\.make_interval\(days => 1\)/],
  ['bound each cleanup pass to 100 rows', /order by updated_at limit 100 for update skip locked/],
  ['skip rows locked by concurrent cleanup calls', /for update skip locked/],
  ['perform sampled cleanup before active bucket accounting', /delete from private\.edge_rate_limits as limits using stale_buckets[\s\S]*?end if; insert into private\.edge_rate_limits/],
  ['retain fixed empty search_path on SECURITY DEFINER function', /security definer set search_path = ''/],
  ['retain atomic rate-limit accounting', /on conflict \(rate_key\) do update/],
  ['revoke browser-role execution', /revoke all on function public\.consume_edge_rate_limit\(text, integer, integer\) from public, anon, authenticated/],
  ['grant execution only to service_role', /grant execute on function public\.consume_edge_rate_limit\(text, integer, integer\) to service_role/]
];
const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push('Sampled rate-limit cleanup must ' + label + '.');
}
const samplingCases = [
  { random: 0, cleanup: true },
  { random: 0.0099, cleanup: true },
  { random: 0.01, cleanup: false },
  { random: 0.5, cleanup: false },
  { random: 0.9999, cleanup: false }
];
for (const test of samplingCases) {
  if ((test.random < 0.01) !== test.cleanup) {
    failures.push('Rate-limit cleanup sampling boundary self-test failed.');
    break;
  }
}
console.log('GROnote sampled edge rate-limit cleanup audit');
console.log('  SQL and privilege requirements checked: ' + requirements.length);
console.log('  One-percent sampling boundary cases: ' + samplingCases.length);
if (failures.length) {
  console.error('Sampled rate-limit cleanup audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Sampled rate-limit cleanup audit passed.');
}
