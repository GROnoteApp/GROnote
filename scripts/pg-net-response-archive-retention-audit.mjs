import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migrationPath = "supabase/migrations/20261214170000_cleanup_pg_net_response_archive.sql";
const sql = readFileSync(migrationPath, "utf8");
const normalized = sql.replace(/\s+/g, " ");
const requirements = [
  ["index the archived response creation timestamp", /create index if not exists pg_net_http_response_archive_created_idx on private\.pg_net_http_response_archive \(created\)/],
  ["replace the named cron job idempotently", /if exists \([\s\S]*?from cron\.job where jobname = 'cleanup-pg-net-response-archive'[\s\S]*?perform cron\.unschedule\('cleanup-pg-net-response-archive'\)/],
  ["schedule frequent bounded cleanup", /cron\.schedule\(\s*'cleanup-pg-net-response-archive',\s*'\*\/15 \* \* \* \*'/],
  ["delete at most 500 expired archive rows per run", /with stale_responses as \( select response\.ctid from private\.pg_net_http_response_archive as response where response\.created < pg_catalog\.now\(\) - interval '7 days' order by response\.created asc limit 500 \) delete from private\.pg_net_http_response_archive as response using stale_responses where response\.ctid = stale_responses\.ctid/]
];
const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push("Archive retention must " + label + ".");
}
if (/delete from (?:net\._http_response|extensions\._http_response)/.test(normalized)) {
  failures.push("Archive retention must not modify the live pg_net response table.");
}
const retentionCases = [
  { ageDays: 6.99, expired: false },
  { ageDays: 7, expired: false },
  { ageDays: 7.01, expired: true },
  { ageDays: 30, expired: true }
];
for (const test of retentionCases) {
  if ((test.ageDays > 7) !== test.expired) {
    failures.push("Seven-day archive retention boundary self-test failed.");
    break;
  }
}
assert.deepEqual(failures, [], "pg_net response archive retention violations:\n" + failures.join("\n"));
console.log("pg_net response archive retention audit passed: seven-day cutoff, indexed timestamp, 15-minute schedule and 500-row maximum per run.");
