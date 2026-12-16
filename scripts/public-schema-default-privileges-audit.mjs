import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  "supabase/migrations/20261216000500_harden_public_schema_default_privileges.sql",
  "utf8"
);
const normalized = migration.replace(/--[^\n]*/g, " ").replace(/\s+/g, " ").toLowerCase();

const requirements = [
  ["tables", /alter default privileges for role postgres in schema public revoke all on tables from public, anon, authenticated;/],
  ["sequences", /alter default privileges for role postgres in schema public revoke all on sequences from public, anon, authenticated;/],
  ["functions", /alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;/]
];

for (const [objectType, pattern] of requirements) {
  assert.match(normalized, pattern, "Future public-schema " + objectType + " must not inherit browser-role privileges.");
}

assert.equal((normalized.match(/alter default privileges for role postgres in schema public/g) || []).length, 3,
  "Only the application migration owner and public schema may be affected.");
assert.doesNotMatch(normalized, /grant\s|for role supabase_admin|schema (?!public\b)[a-z_]+/i,
  "The migration must not grant privileges or alter platform-managed roles/schemas.");

const revokeTargets = normalized.match(/revoke all on (?:tables|sequences|functions) from ([^;]+);/g) || [];
assert.equal(revokeTargets.length, 3, "All supported application object classes must be covered.");

console.log("Public-schema default-privilege audit passed: future tables, sequences and functions created by the postgres migration role deny PUBLIC, anon and authenticated by default.");
