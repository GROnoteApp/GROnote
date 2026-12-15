import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const path = new URL("../supabase/migrations/20261216000600_reconcile_bounded_retention_cron_jobs.sql", import.meta.url);
const sql = readFileSync(path, "utf8").replace(/\\s+/g, " ");
const jobs = [
  {
    name: "pg_net response archive",
    job: "cleanup-pg-net-response-archive",
    table: "private.pg_net_http_response_archive",
    cte: "stale_responses",
    key: "response.ctid",
    time: "response.created"
  },
  {
    name: "pg_cron run history",
    job: "cleanup-cron-job-run-details",
    table: "cron.job_run_details",
    cte: "stale_runs",
    key: "details.runid",
    time: "details.end_time"
  }
];
for (const item of jobs) {
  assert.match(sql, new RegExp("cron\\.unschedule\\('" + item.job + "'\\)"), item.name + " must replace the existing job.");
  assert.match(sql, new RegExp("cron\\.schedule\\(\\s*'" + item.job + "',\\s*'\\*\\/15 \\* \\* \\* \\*'"), item.name + " must run every 15 minutes.");
  const escapedTable = item.table.replace(/[.]/g, "\\.");
  const pattern = new RegExp("with " + item.cte + " as \\( select " + item.key.replace(/[.]/g, "\\.") + " from " + escapedTable + "[\\s\\S]*?" + item.time.replace(/[.]/g, "\\.") + " < pg_catalog\\.now\\(\\) - interval '7 days'[\\s\\S]*?order by " + item.time.replace(/[.]/g, "\\.") + " asc limit 500 for update skip locked \\) delete from " + escapedTable);
  assert.match(sql, pattern, item.name + " must use a seven-day cutoff, 500-row cap and SKIP LOCKED.");
}
assert.doesNotMatch(sql, /delete from (?:private\\.pg_net_http_response_archive|cron\\.job_run_details)\\s+where/i, "No unbounded retention DELETE is allowed.");
console.log("Bounded retention cron reconciliation audit passed (2 jobs, 500 rows per run, seven-day retention).");
