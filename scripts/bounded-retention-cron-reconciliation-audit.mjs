import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const path = new URL("../supabase/migrations/20261216000600_reconcile_bounded_retention_cron_jobs.sql", import.meta.url);
const sql = readFileSync(path, "utf8");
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
  assert.ok(sql.includes("cron.unschedule('" + item.job + "')"), item.name + " must replace the existing job.");
  assert.match(sql, new RegExp("cron\\.schedule\\(\\s*'" + item.job + "',\\s*'\\*\\/15 \\* \\* \\* \\*'"), item.name + " must run every 15 minutes.");
  assert.ok(sql.includes("from " + item.table + " as " + (item.name === "pg_net response archive" ? "response" : "details")), item.name + " must select from the intended table.");
  assert.ok(sql.includes(item.time + " < pg_catalog.now() - interval '7 days'"), item.name + " must retain the seven-day cutoff.");
  assert.match(sql, new RegExp("with " + item.cte + " as \\([\\s\\S]*?order by " + item.time.replace(".", "\\.") + " asc\\s+limit 500\\s+for update skip locked\\s*\\)\\s*delete from " + item.table.replace(".", "\\.")), item.name + " must use a 500-row batch and SKIP LOCKED.");
}
assert.doesNotMatch(sql, /delete from (?:private\\.pg_net_http_response_archive|cron\\.job_run_details)\\s+where/i, "No unbounded retention DELETE is allowed.");
console.log("Bounded retention cron reconciliation audit passed (2 jobs, 500 rows per run, seven-day retention).");
