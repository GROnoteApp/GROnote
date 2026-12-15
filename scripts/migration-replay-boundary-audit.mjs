import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = name => readFileSync("supabase/migrations/" + name, "utf8");
const ownerRls = migration("20261116000100_multi_user_rls.sql");
const usernames = migration("20261124000100_unique_usernames.sql");
const publicGrants = migration("20261130000100_harden_public_data_access.sql");
const defaultGrants = migration("20261130000200_restrict_future_public_grants.sql");
const publicDeny = migration("20261130000400_add_deny_policies_to_private_tables.sql");
const privateDeny = migration("20261130000800_add_deny_policies_to_private_security_tables.sql");
const mfaRpc = migration("20261130000900_add_backend_mfa_status_check.sql");
const sessionGuard = migration("20261208125744_reconcile_active_session_mfa_rls_guard.sql");

// Legacy owner-policy reconciliation must not remove the later restrictive
// session/MFA gate. PostgreSQL combines permissive owner policies with
// restrictive policies using AND, so both layers must remain present.
assert.ok(ownerRls.includes("alter table public.plants enable row level security"), "Plant RLS must remain enabled on replay.");
assert.ok(ownerRls.includes("alter table public.plant_logs enable row level security"), "Plant-log RLS must remain enabled on replay.");
assert.ok(ownerRls.includes("alter table public.user_plant_locations enable row level security"), "Location RLS must remain enabled on replay.");
assert.doesNotMatch(ownerRls, /drop policy if exists ["']Require active session and enrolled MFA["']/i,
  "Legacy owner-policy replay must not remove the restrictive session/MFA policy.");
assert.ok(sessionGuard.includes("as restrictive for all to authenticated"), "The session/MFA gate must remain restrictive.");
assert.equal((sessionGuard.match(/as restrictive for all to authenticated/g) || []).length, 7,
  "The restrictive session/MFA gate must cover all seven client-facing garden tables.");

// Username bootstrap replay must preserve user-selected usernames and the
// grants required by the invoker-scoped claim RPC.
assert.ok(usernames.includes("on conflict (user_id) do nothing"), "Username bootstrap must not overwrite an existing claim.");
assert.ok(usernames.includes("security invoker"), "Username claim RPC must remain invoker-scoped.");
assert.ok(usernames.includes("grant select, insert, update on table public.gronote_usernames to authenticated"),
  "Username bootstrap replay must preserve the invoker RPC table grants.");

// Replaying the public-data hardening migration must retain only the intended
// authenticated grants and reapply function search_path restrictions.
assert.ok(publicGrants.includes("revoke all on table public.gronote_usernames, public.govee_sensor_readings,"),
  "Public-data hardening must revoke broad browser grants on restricted tables.");
assert.ok(publicGrants.includes("grant select, insert, update on table public.gronote_usernames to authenticated"),
  "Public-data hardening must preserve the username RPC's minimum table grants.");
assert.ok(publicGrants.includes("alter function public.set_updated_at() set search_path = ''"),
  "Public-data hardening must pin the trigger function search_path.");
assert.ok(publicGrants.includes("alter function public.trg_set_updated_at() set search_path = ''"),
  "Public-data hardening must pin the trigger wrapper search_path.");

// Default privileges must remain restrictive for future objects created by
// the application migration owner.
assert.ok(defaultGrants.includes("alter default privileges for role postgres in schema public"),
  "Default privileges must explicitly target the application migration owner.");
assert.ok(defaultGrants.includes("revoke all on tables from anon, authenticated"),
  "Future public tables must not inherit browser grants.");
assert.ok(defaultGrants.includes("revoke all on sequences from anon, authenticated"),
  "Future public sequences must not inherit browser grants.");
assert.ok(defaultGrants.includes("revoke execute on functions from public, anon, authenticated"),
  "Future public functions must not inherit browser execution grants.");

// Server-only tables must keep explicit, replayable browser-deny policies.
for (const [source, table, policy] of [
  [publicDeny, "public.feed_email_templates", "No direct API access to feed email templates"],
  [publicDeny, "public.govee_sensor_readings", "No direct API access to Govee sensor readings"],
  [privateDeny, "private.edge_rate_limits", "Deny browser access to rate limit records"],
  [privateDeny, "private.pg_net_http_response_archive", "Deny browser access to archived pg_net responses"]
]) {
  assert.ok(source.includes('drop policy if exists "' + policy + '" on ' + table),
    "Replay must remove the prior version of the deny policy for " + table + ".");
  assert.ok(source.includes('create policy "' + policy + '"'),
    "Replay must recreate the deny policy for " + table + ".");
  assert.ok(source.includes("for all to anon, authenticated"),
    "The deny policy for " + table + " must cover all browser operations.");
}
assert.equal((publicDeny.match(/using \(false\) with check \(false\)/g) || []).length, 2,
  "Both public server-only tables must use unconditional deny predicates.");
assert.equal((privateDeny.match(/using \(false\) with check \(false\)/g) || []).length, 2,
  "Both private server-only tables must use unconditional deny predicates.");

// The backend MFA status helper must be replaced safely and remain backend-only.
assert.ok(mfaRpc.includes("create or replace function private.gronote_user_has_verified_mfa"),
  "MFA status helper must use replay-safe CREATE OR REPLACE.");
assert.ok(mfaRpc.includes("set search_path = ''"), "MFA status helper must pin an empty search_path.");
assert.ok(mfaRpc.includes("revoke all on function private.gronote_user_has_verified_mfa(uuid) from public, anon, authenticated"),
  "MFA status helper must remain unavailable to browser roles.");
assert.ok(mfaRpc.includes("grant execute on function private.gronote_user_has_verified_mfa(uuid) to service_role"),
  "Only service_role may execute the backend MFA status helper.");

console.log("Migration replay boundary audit passed: owner RLS, restrictive session/MFA enforcement, username claims, public/default grants, server-only deny policies and backend MFA RPC.");
