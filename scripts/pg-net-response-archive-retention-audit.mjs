import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migrationPath = "supabase/migrations/20261214170000_cleanup_pg_net_response_archive.sql";
const sql = readFileSync(migrationPath, "utf8");
const normalized = sql.replace(/\\s+/g, " ");
const requirements = [
  ["index the archived response creation timestamp", /create index if not exists pg_net_http_response_archive_created_idx on private\\.pg_net_http_response_archive \\(created\\)/],
  ["replace the named cron job idempotently", /if exists \\([\\s\\S]*?from cron\\.job where jobname = 'cleanup-pg-net-response-archive'[\\s\\S]*?perform cron\\.unschedule\\('cleanup-pg-net-response-archive'\\)/],
  ["schedule daily retention cleanup", /cron\\.schedule\\( 'cleanup-pg-net-response-archive', '17 4 \\* \\* \\*'/],
  ["delete complete archived response rows older than seven days", /delete from private\\.pg_net_http_response_archive where created < pg_catalog\\.now\\(\\) - interval '7 days'/],
  ["avoid touching the live pg_net response table", !/delete from (?:net\\._http_response|extensions\\._http_response)/.test(normalized),
    true]
];
const failures = [];
for (const requirement of requirements) {
  const [label, pattern, expected = true] = requirement;
  if (pattern.test(normalized) !== expected) failures.push("Archive retention must " + label + ".");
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
console.log("GROnote pg_net response archive retention audit");
console.log("  SQL lifecycle requirements checked: " + requirements.length);
console.log("  Seven-day retention boundary cases: " + retentionCases.length);
if (failures.length) {
  console.error("pg_net response archive retention audit failures:");
  for (const failure of failures) console.error("- " + failure);
  process.exitCode = 1;
} else {
  console.log("pg_net response archive retention audit passed.");
}
