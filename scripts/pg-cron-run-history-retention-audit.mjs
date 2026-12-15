import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migrationPath = new URL('../supabase/migrations/20261214180000_cleanup_pg_cron_run_history.sql', import.meta.url);
const sql = readFileSync(migrationPath, 'utf8');
const normalized = sql.replace(/\s+/g, ' ');
const requirements = [
  ['replace the named cleanup job idempotently', /if exists \( select 1 from cron\.job where jobname = 'cleanup-cron-job-run-details' \) then perform cron\.unschedule\('cleanup-cron-job-run-details'\); end if;/],
  ['schedule frequent cleanup every 15 minutes', /cron\.schedule\( 'cleanup-cron-job-run-details', '\*\/15 \* \* \* \*'/],
  ['delete at most 500 completed run records older than seven days', /with stale_runs as \( select details\.runid from cron\.job_run_details as details where details\.end_time < pg_catalog\.now\(\) - interval '7 days' order by details\.end_time asc limit 500 \) delete from cron\.job_run_details as details using stale_runs where details\.runid = stale_runs\.runid/]
];
const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push('Cron run-history cleanup must ' + label + '.');
}
assert.match(normalized, /where details\.end_time < pg_catalog\.now\(\) - interval '7 days'/,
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
assert.deepEqual(failures, [], 'Cron run-history retention violations:\n' + failures.join('\n'));
console.log('pg_cron run-history retention audit passed: seven-day cutoff, 15-minute schedule and 500-row maximum per run.');
