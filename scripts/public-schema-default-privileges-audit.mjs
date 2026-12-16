import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schemaMigration = readFileSync(
  "supabase/migrations/20261216000500_harden_public_schema_default_privileges.sql",
  "utf8"
);
const globalMigration = readFileSync(
  "supabase/migrations/20261216000600_revoke_global_public_function_execute.sql",
  "utf8"
);
const normalize = (source) => source.replace(/--[^\n]*/g, " ").replace(/\s+/g, " ").toLowerCase();
const schemaSql = normalize(schemaMigration);
const globalSql = normalize(globalMigration);

const schemaRequirements = [
  ["tables", /alter default privileges for role postgres in schema public revoke all on tables from public, anon, authenticated;/],
  ["sequences", /alter default privileges for role postgres in schema public revoke all on sequences from public, anon, authenticated;/],
  ["functions", /alter default privileges for role postgres in schema public revoke all on functions from public, anon, authenticated;/]
];

for (const [objectType, pattern] of schemaRequirements) {
  assert.match(schemaSql, pattern, "Future public-schema " + objectType + " must not inherit browser-role privileges.");
}

assert.equal((schemaSql.match(/alter default privileges for role postgres in schema public/g) || []).length, 3,
  "Schema-scoped defaults must affect only the postgres migration owner and public schema.");
assert.match(globalSql,
  /alter default privileges for role postgres revoke execute on functions from public, anon, authenticated;/,
  "The built-in global PUBLIC function-execution default must be revoked for the postgres migration role.");
assert.equal((globalSql.match(/alter default privileges for role postgres/g) || []).length, 1,
  "The global correction must be scoped only to the postgres migration role.");
assert.doesNotMatch(schemaSql + " " + globalSql, /grant\s|for role supabase_admin|schema (?!public\b)[a-z_]+/i,
  "The migrations must not grant privileges or alter platform-managed roles/schemas.");

console.log("Default-privilege audit passed: future public-schema tables, sequences and functions created by postgres deny PUBLIC, anon and authenticated; the built-in global function EXECUTE grant is also revoked.");
