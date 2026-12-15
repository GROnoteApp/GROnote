import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const cron = readFileSync("supabase/cron/dedicated-cron-secrets.sql", "utf8");
const responseRetention = readFileSync("supabase/migrations/20261214170000_cleanup_pg_net_response_archive.sql", "utf8");
const runHistoryRetention = readFileSync("supabase/migrations/20261214180000_cleanup_pg_cron_run_history.sql", "utf8");
const limiter = readFileSync("supabase/migrations/20261130212138_add_private_edge_function_rate_limiter.sql", "utf8");
const privateRls = readFileSync("supabase/migrations/20261130212718_enable_rls_on_private_security_tables.sql", "utf8");
const privateDeny = readFileSync("supabase/migrations/20261130000800_add_deny_policies_to_private_security_tables.sql", "utf8");
const mfaRpc = readFileSync("supabase/migrations/20261130213630_expose_service_role_only_mfa_status_rpc.sql", "utf8");

const scheduled = [
  { job: "flora-send-feed-reminders-every-15-min", endpoint: "/functions/v1/send-feed-reminders", secret: "feed_reminders_cron_secret" },
  { job: "govee-sensor-sampler-every-15-min", endpoint: "/functions/v1/govee-sensor-sampler", secret: "govee_sampler_cron_secret" },
  { job: "weekly-govee-grow-tent-summary", endpoint: "/functions/v1/weekly-govee-summary", secret: "govee_summary_cron_secret" }
];

assert.ok(cron.includes("vault.decrypted_secrets"), "Scheduled requests must retrieve credentials from Vault.");
assert.ok(cron.includes("flora_supabase_url"), "Scheduled requests must retrieve the project URL from Vault.");
assert.equal((cron.match(/net\.http_post\(/g) || []).length, scheduled.length,
  "The dedicated cron SQL must define exactly the three expected scheduled HTTP requests.");
assert.equal((cron.match(/timeout_milliseconds := 30000/g) || []).length, scheduled.length,
  "Every scheduled HTTP request must use the bounded 30-second timeout.");
for (const item of scheduled) {
  assert.ok(cron.includes(item.job), "Missing required scheduled job: " + item.job);
  assert.ok(cron.includes(item.endpoint), "Missing fixed Edge Function endpoint: " + item.endpoint);
  assert.ok(cron.includes(item.secret), "Missing dedicated Vault secret: " + item.secret);
  assert.ok(cron.includes("'Authorization', 'Bearer '"), "Scheduled calls must use bearer authorization.");
}
assert.ok(cron.includes("if v_job_id is null then raise exception"),
  "Missing scheduled jobs must fail the migration rather than silently remain unconfigured.");
assert.ok(cron.includes("cron.alter_job("), "Existing scheduled jobs must be updated in place.");
assert.ok(!cron.includes("Bearer ey") && !cron.includes("Bearer sk_"),
  "The cron SQL must not embed credential values.");

const responseNormalized = responseRetention.replace(/\s+/g, " ");
const historyNormalized = runHistoryRetention.replace(/\s+/g, " ");
assert.ok(responseNormalized.includes("private.pg_net_http_response_archive"), "Response archive cleanup must target the private archive.");
assert.ok(responseNormalized.includes("create index if not exists pg_net_http_response_archive_created_idx"), "Response archive retention must have a created-time index.");
assert.ok(responseNormalized.includes("cron.unschedule('cleanup-pg-net-response-archive')"), "Response cleanup scheduling must be idempotent.");
assert.ok(responseNormalized.includes("cron.schedule("), "Response cleanup must be scheduled.");
assert.match(responseNormalized, /delete from private\.pg_net_http_response_archive as response using stale_responses where response\.ctid = stale_responses\.ctid/,
  "Response cleanup must delete only rows selected into the bounded batch.");
assert.match(responseNormalized, /response\.created < pg_catalog\.now\(\) - interval '7 days'/,
  "Response archive cleanup must use a server-side seven-day age cutoff.");
assert.match(responseNormalized, /order by response\.created asc limit 500/,
  "Response archive cleanup must select no more than 500 oldest expired rows per run.");
assert.match(responseNormalized, /cron\.schedule\( 'cleanup-pg-net-response-archive', '\*\/15 \* \* \* \*'/,
  "Response archive cleanup must run every 15 minutes to drain backlogs gradually.");

assert.ok(historyNormalized.includes("cron.unschedule('cleanup-cron-job-run-details')"), "Cron history cleanup scheduling must be idempotent.");
assert.ok(historyNormalized.includes("cron.schedule("), "Cron history cleanup must be scheduled.");
assert.match(historyNormalized, /delete from cron\.job_run_details as details using stale_runs where details\.runid = stale_runs\.runid/,
  "Cron history cleanup must delete only rows selected into the bounded batch.");
assert.match(historyNormalized, /details\.end_time < pg_catalog\.now\(\) - interval '7 days'/,
  "Cron history cleanup must use a server-side seven-day age cutoff.");
assert.match(historyNormalized, /order by details\.end_time asc limit 500/,
  "Cron history cleanup must select no more than 500 oldest expired rows per run.");
assert.match(historyNormalized, /cron\.schedule\( 'cleanup-cron-job-run-details', '\*\/15 \* \* \* \*'/,
  "Cron history cleanup must run every 15 minutes to drain backlogs gradually.");

assert.ok(limiter.includes("create schema if not exists private"), "The rate-limit table must live in the private schema.");
assert.ok(limiter.includes("revoke all on schema private from public, anon, authenticated"), "Browser roles must have no private-schema privileges.");
assert.ok(limiter.includes("revoke all on table private.edge_rate_limits from public, anon, authenticated"), "Browser roles must have no rate-limit table privileges.");
assert.ok(limiter.includes("revoke all on function public.consume_edge_rate_limit(text, integer, integer) from public, anon, authenticated"), "Browser roles must not execute the rate-limit RPC.");
assert.ok(limiter.includes("grant execute on function public.consume_edge_rate_limit(text, integer, integer) to service_role"), "Only the backend service role should execute the rate-limit RPC.");
assert.ok(privateRls.includes("alter table private.edge_rate_limits enable row level security"), "Rate-limit records must have RLS enabled.");
assert.ok(privateRls.includes("alter table private.pg_net_http_response_archive enable row level security"), "Archived HTTP responses must have RLS enabled.");
assert.ok(privateDeny.includes("using (false) with check (false)"), "Private security tables must retain explicit deny policies.");
assert.ok(mfaRpc.includes("revoke all on function public.gronote_user_has_verified_mfa(uuid) from public, anon, authenticated"), "Browser roles must not execute the private MFA-status RPC.");
assert.ok(mfaRpc.includes("grant execute on function public.gronote_user_has_verified_mfa(uuid) to service_role"), "The MFA-status RPC must remain service-role-only.");

console.log("PostgreSQL cron, Vault secret, bounded retention and private security-data boundary audit passed.");
