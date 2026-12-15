import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const feedRls = readFileSync("supabase/migrations/20261208125421_optimize_feed_reminder_rls_initplan.sql", "utf8");
const sessionGuard = readFileSync("supabase/migrations/20261216000300_track_account_ban_session_guard.sql", "utf8");
const guardPolicies = readFileSync("supabase/migrations/20261208125744_reconcile_active_session_mfa_rls_guard.sql", "utf8");
const grants = readFileSync("supabase/migrations/20261130000100_harden_public_data_access.sql", "utf8");
const privateDeny = readFileSync("supabase/migrations/20261130000400_add_deny_policies_to_private_tables.sql", "utf8");
const adminSession = readFileSync("supabase/migrations/20261208194500_enforce_live_admin_sessions.sql", "utf8");

// Feed reminders are user-owned data. All CRUD operations must be
// authenticated and use the same owner predicate for reads and writes.
const feedPolicies = [
  { operation: "select", name: "Users can view their own feed reminders" },
  { operation: "insert", name: "Users can create their own feed reminders" },
  { operation: "update", name: "Users can update their own feed reminders" },
  { operation: "delete", name: "Users can delete their own feed reminders" }
];
for (const item of feedPolicies) {
  assert.ok(feedRls.includes('create policy "' + item.name + '" on public.feed_reminders'),
    "Missing feed reminder " + item.operation + " policy.");
  assert.ok(feedRls.includes("for " + item.operation + " to authenticated"),
    "Feed reminder " + item.operation + " must be authenticated.");
}
assert.equal((feedRls.match(/\(select auth\.uid\(\)\) = user_id/g) || []).length, 5,
  "Feed reminder SELECT, INSERT, UPDATE USING and WITH CHECK, and DELETE must all be owner-scoped.");
assert.ok(grants.includes("public.feed_reminders, public.user_plant_locations to authenticated"),
  "Authenticated users must retain the intended feed reminder table privileges.");
assert.ok(grants.includes("from anon, authenticated"),
  "Feed reminder privileges must first be revoked before narrowly granting authenticated access.");

// The restrictive session guard must fail closed on missing identity, missing
// or malformed session claims, revoked/expired sessions, unverified email,
// and missing AAL2 whenever the account has a verified MFA factor.
assert.ok(sessionGuard.includes("security definer"), "The session guard must execute with its controlled database privileges.");
assert.ok(sessionGuard.includes("set search_path = ''"), "The session guard must pin an empty search path.");
assert.ok(sessionGuard.includes("v_user_id := auth.uid()"), "The guard must derive identity from the verified request context.");
assert.ok(sessionGuard.includes("v_claims := auth.jwt()"), "The guard must inspect verified JWT claims.");
assert.ok(sessionGuard.includes("if v_user_id is null then\n    return false;"), "Missing authenticated identity must fail closed.");
assert.ok(sessionGuard.includes("u.email_confirmed_at is not null"), "Unverified email accounts must be denied.");
assert.ok(sessionGuard.includes("u.deleted_at is null"), "Deleted accounts must be denied by the session guard.");
assert.ok(sessionGuard.includes("u.banned_until is null or u.banned_until <= pg_catalog.now()"), "Currently banned accounts must be denied by the session guard.");
assert.ok(sessionGuard.includes("nullif(v_claims ->> 'session_id', '')::uuid"), "The guard must parse the session ID claim.");
assert.ok(sessionGuard.includes("when invalid_text_representation then\n      return false;"), "Malformed session IDs must fail closed.");
assert.ok(sessionGuard.includes("s.id = v_session_id"), "The session claim must resolve to an actual Auth session.");
assert.ok(sessionGuard.includes("s.user_id = v_user_id"), "The session must belong to the authenticated user.");
assert.ok(sessionGuard.includes("s.not_after is null or s.not_after > pg_catalog.now()"), "Expired Auth sessions must be denied.");
assert.ok(sessionGuard.includes("f.status = 'verified'"), "MFA enforcement must depend on verified factors.");
assert.ok(sessionGuard.includes("coalesce(v_claims ->> 'aal', 'aal1') <> 'aal2'"), "Enrolled MFA accounts must require AAL2.");
assert.ok(sessionGuard.includes("revoke all on function private.gronote_session_security_ok() from public, anon, service_role"),
  "The session guard must not be executable by public, anonymous or service-role API callers.");
assert.ok(sessionGuard.includes("grant execute on function private.gronote_session_security_ok() to authenticated"),
  "Only authenticated database sessions should evaluate the guard through RLS.");

// The guard is restrictive, not permissive, and must cover every client-facing
// garden table so a permissive owner policy cannot bypass session security.
const guardedTables = [
  "public.plants",
  "public.plant_logs",
  "public.feed_reminders",
  "public.user_plant_locations",
  "public.gronote_usernames",
  "public.govee_sensor_readings",
  "public.feed_email_templates"
];
assert.equal((guardPolicies.match(/as restrictive for all to authenticated/g) || []).length, guardedTables.length,
  "Every protected table must have one restrictive all-operation session policy.");
for (const table of guardedTables) {
  assert.ok(guardPolicies.includes("alter table " + table + " enable row level security"),
    "RLS must be enabled for " + table + ".");
  assert.ok(guardPolicies.includes('create policy "Require active session and enrolled MFA" on ' + table),
    "Missing restrictive session/MFA policy for " + table + ".");
}
assert.equal((guardPolicies.match(/using \(private\.gronote_session_security_ok\(\)\)/g) || []).length, guardedTables.length,
  "Every guarded table must enforce the session check for reads and deletes.");
assert.equal((guardPolicies.match(/with check \(private\.gronote_session_security_ok\(\)\)/g) || []).length, guardedTables.length,
  "Every guarded table must enforce the session check for inserts and updates.");

// Server-only tables remain denied to browser roles even if grants or other
// permissive policies are introduced later.
assert.ok(privateDeny.includes("on public.feed_email_templates for all to anon, authenticated"),
  "Feed email templates must deny all direct browser API operations.");
assert.ok(privateDeny.includes("on public.govee_sensor_readings for all to anon, authenticated"),
  "Govee sensor readings must deny all direct browser API operations.");
assert.equal((privateDeny.match(/using \(false\) with check \(false\)/g) || []).length, 2,
  "Both server-only tables must use explicit default-deny policies.");
assert.ok(adminSession.includes("revoke all on function public.gronote_admin_session_is_active(uuid, uuid) from public, anon, authenticated"),
  "The privileged live-admin-session RPC must be unavailable to browser roles.");
assert.ok(adminSession.includes("grant execute on function public.gronote_admin_session_is_active(uuid, uuid) to service_role"),
  "Only backend service role may execute the live-admin-session RPC.");

console.log("Feed reminder RLS and session guard audit passed: owner-scoped CRUD, live unexpired Auth session, verified email, active account, conditional AAL2, restrictive all-table guard and server-only data denial.");
