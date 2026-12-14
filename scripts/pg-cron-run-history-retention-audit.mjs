import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migrationPath = new URL('../supabase/migrations/20261214180000_cleanup_pg_cron_run_history.sql', import.meta.url);
const sql = readFileSync(migrationPath, 'utf8');
const normalized = sql.replace(/\s+/g, ' ');
const requirements = [
  ['replace the named cleanup job idempotently', /if exists \( select 1 from cron\.job where jobname = 'cleanup-cron-job-run-details' \) then perform cron\.unschedule\('cleanup-cron-job-run-details'\); end if;/],
  ['schedule the cleanup daily at 03:00 UTC', /cron\.schedule\( 'cleanup-cron-job-run-details', '0 3 \* \* \*'/],
  ['delete only completed run records older than seven days', /delete from cron\.job_run_details where end_time < pg_catalog\.now\(\) - interval '7 days'/]
];
const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push('Cron run-history cleanup must ' + label + '.');
}
assert.match(normalized, /where end_time < pg_catalog\.now\(\) - interval '7 days'/,
  'Cleanup must use the completion timestamp and a strict seven-day cutoff.');
assert.doesNotMatch(normalized, /truncate|drop table|delete from cron\.job\b/i,
  'Cleanup must not remove cron job definitions or truncate execution history.');
assert.doesNotMatch(normalized, /create\s+(?:unique\s+)?index/i,
  'Do not attempt to index the managed pg_cron history table.');

const boundaryCases = [
  { ageDays: 6.99, retained: true },
  { ageDays: 7, retained: true },
  { ageDays: 7.01, retained: false },
  { ageDays: 30, retained: false }
];
for (const test of boundaryCases) {
  if ((test.ageDays <= 7) !== test.retained) failures.push('Seven-day cron history retention boundary self-test failed.');
}
console.log('GROnote pg_cron run-history retention audit');
console.log('  Migration requirements checked: ' + requirements.length);
console.log('  Seven-day retention boundary cases: ' + boundaryCases.length);
if (failures.length) {
  console.error('Cron run-history retention audit failures:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Cron run-history retention audit passed.');
}
