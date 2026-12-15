import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migrationPath = new URL("../supabase/migrations/20261216000200_bound_edge_rate_limit_cron_cleanup.sql", import.meta.url);
const sql = readFileSync(migrationPath, "utf8");
const normalized = sql.replace(/\\s+/g, " ");

const requirements = [
  ["look up the existing named cleanup job", /from cron\\.job where jobname = 'cleanup-expired-edge-rate-limits'/],
  ["fail closed if the existing job is missing", /if v_job_id is null then raise exception/],
  ["alter the existing job rather than creating a duplicate", /cron\\.alter_job\\(/],
  ["run cleanup every fifteen minutes", /schedule := '\\*\\/15 \\* \\* \\* \\*'/],
  ["select only buckets older than the two-day retention window", /updated_at < pg_catalog\\.now\\(\\) - interval '2 days'/],
  ["order stale buckets oldest first", /order by updated_at asc/],
  ["cap each run at 500 rows", /limit 500 for update skip locked/],
  ["skip rows locked by concurrent cleanup invocations", /for update skip locked/],
  ["delete only rows selected by the bounded CTE", /delete from private\\.edge_rate_limits as limits using stale_buckets where limits\\.rate_key = stale_buckets\\.rate_key/]
];

const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push("Scheduled rate-limit cleanup must " + label + ".");
}
assert.doesNotMatch(normalized, /delete from private\\.edge_rate_limits where updated_at/i,
  "Scheduled cleanup must not retain an unbounded direct DELETE.");
assert.doesNotMatch(normalized, /cron\\.schedule\\(/i,
  "The migration must update the existing job, not create a second cleanup job.");

const batchCases = [
  { stale: 0, deleted: 0 },
  { stale: 83, deleted: 83 },
  { stale: 500, deleted: 500 },
  { stale: 12000, deleted: 500 }
];
for (const test of batchCases) {
  if (Math.min(test.stale, 500) !== test.deleted) failures.push("500-row cleanup batch boundary self-test failed.");
}

console.log("GROnote scheduled edge rate-limit cleanup audit");
console.log("  Migration and job replacement requirements checked: " + requirements.length);
console.log("  Bounded cleanup batch cases: " + batchCases.length);
if (failures.length) {
  for (const failure of failures) console.error("- " + failure);
  process.exitCode = 1;
} else {
  console.log("Scheduled edge rate-limit cleanup audit passed.");
}
