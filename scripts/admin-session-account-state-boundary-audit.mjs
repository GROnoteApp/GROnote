import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261216000400_harden_admin_session_account_state.sql",
  "utf8"
);
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");

assert.match(migration, /create or replace function public\\.gronote_admin_session_is_active\\(\\s*p_user_id uuid,\\s*p_session_id uuid\\s*\\)/);
assert.match(migration, /returns boolean\\s+language sql\\s+stable\\s+security definer\\s+set search_path = ''/);
assert.match(migration, /u\\.email_confirmed_at is not null/);
assert.match(migration, /u\\.deleted_at is null/, "Deleted administrator accounts must be denied.");
assert.match(migration, /u\\.banned_until is null or u\\.banned_until <= pg_catalog\\.now\\(\\)/,
  "Currently banned administrator accounts must be denied.");
assert.match(migration, /s\\.id = p_session_id/);
assert.match(migration, /s\\.user_id = u\\.id/);
assert.match(migration, /s\\.not_after is null or s\\.not_after > pg_catalog\\.now\\(\\)/,
  "Expired Auth sessions must be denied.");
assert.match(migration, /revoke all on function public\\.gronote_admin_session_is_active\\(uuid, uuid\\) from public, anon, authenticated/);
assert.match(migration, /grant execute on function public\\.gronote_admin_session_is_active\\(uuid, uuid\\) to service_role/);
assert.ok(runner.includes('"scripts/admin-session-account-state-boundary-audit.mjs"'),
  "The admin session account-state audit must run in the grouped security suite.");

const requiredChecks = [
  /u\\.deleted_at is null/,
  /u\\.banned_until is null or u\\.banned_until <= pg_catalog\\.now\\(\\)/,
  /s\\.id = p_session_id/,
  /s\\.not_after is null or s\\.not_after > pg_catalog\\.now\\(\\)/
];
for (const pattern of requiredChecks) {
  assert.equal(pattern.test(migration), true, "Admin session guard regression fixture failed: " + pattern);
}
console.log("Administrator session account-state boundary audit passed.");
