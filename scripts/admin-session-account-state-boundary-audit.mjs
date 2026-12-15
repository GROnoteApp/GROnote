import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261216000400_harden_admin_session_account_state.sql",
  "utf8"
);
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");

const required = [
  "create or replace function public.gronote_admin_session_is_active(",
  "returns boolean",
  "language sql",
  "stable",
  "security definer",
  "set search_path = ''",
  "u.email_confirmed_at is not null",
  "u.deleted_at is null",
  "u.banned_until is null or u.banned_until <= pg_catalog.now()",
  "s.id = p_session_id",
  "s.user_id = u.id",
  "s.not_after is null or s.not_after > pg_catalog.now()",
  "revoke all on function public.gronote_admin_session_is_active(uuid, uuid) from public, anon, authenticated",
  "grant execute on function public.gronote_admin_session_is_active(uuid, uuid) to service_role"
];
for (const check of required) {
  assert.ok(migration.includes(check), "Administrator session guard is missing: " + check);
}
assert.ok(runner.includes('"scripts/admin-session-account-state-boundary-audit.mjs"'),
  "The admin session account-state audit must run in the grouped security suite.");
console.log("Administrator session account-state boundary audit passed.");
