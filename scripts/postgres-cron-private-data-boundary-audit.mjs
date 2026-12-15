import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const cron = readFileSync("supabase/cron/dedicated-cron-secrets.sql", "utf8");
const responseRetention = readFileSync("supabase/migrations/20261214170000_cleanup_pg_net_response_archive.sql", "utf8");
const runHistoryRetention = readFileSync("supabase/migrations/20261214180000_cleanup_pg_cron_run_history.sql", "utf8");
const limiter = readFileSync("supabase/migrations/20261130000500_add_private_edge_function_rate_limiter.sql", "utf8");
const privateRls = readFileSync("supabase/migrations/20261130000700_enable_rls_on_private_security_tables.sql", "utf8");
const privateDeny = readFileSync("supabase/migrations/20261130000800_add_deny_policies_to_private_security_tables.sql", "utf8");
const mfaRpc = readFileSync("supabase/migrations/20261130001000_expose_service_role_only_mfa_status_rpc.sql", "utf8");

// Every scheduled Edge Function must have a stable job identity, a dedicated
// Vault secret, a server-side bearer header and a bounded HTTP request.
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

// The archived HTTP response body/header snapshot and cron execution history
// are operationally sensitive and must have finite retention windows.
assert.ok(responseRetention.includes("private.pg_net_http_response_archive"), "Response archive cleanup must target the private archive.");
assert.ok(responseRetention.includes("create index if not exists pg_net_http_response_archive_created_idx"), "Response archive retention must have a created-time index.");
assert.ok(responseRetention.includes("cron.unschedule('cleanup-pg-net-response-archive')"), "Response cleanup scheduling must be idempotent.");
assert.ok(responseRetention.includes("cron.schedule("), "Response cleanup must be scheduled.");
assert.ok(responseRetention.includes("delete from private.pg_net_http_response_archive"), "Response cleanup must delete expired archive rows.");
assert.ok(responseRetention.includes("interval '7 days'"), "Response archive retention must remain bounded to seven days.");
assert.ok(responseRetention.includes("where created < pg_catalog.now()"), "Response archive cleanup must use a server-side age cutoff.");

assert.ok(runHistoryRetention.includes("cron.unschedule('cleanup-cron-job-run-details')"), "Cron history cleanup scheduling must be idempotent.");
assert.ok(runHistoryRetention.includes("cron.schedule("), "Cron history cleanup must be scheduled.");
assert.ok(runHistoryRetention.includes("delete from cron.job_run_details"), "Cron history cleanup must target execution history.");
assert.ok(runHistoryRetention.includes("interval '7 days'"), "Cron execution history retention must remain bounded to seven days.");
assert.ok(runHistoryRetention.includes("where end_time < pg_catalog.now()"), "Cron history cleanup must use a server-side age cutoff.");

// Private rate-limit records must be inaccessible to browser roles, while
// the RPC that mutates them remains service-role-only.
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

console.log("PostgreSQL cron, Vault secret, retention and private security-data boundary audit passed.");
