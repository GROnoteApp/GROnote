import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

const migrationRoot = "supabase/migrations";
assert.ok(existsSync(migrationRoot), "Supabase migration directory must exist.");

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

const migrations = walk(migrationRoot).filter(path => path.endsWith(".sql")).sort();
assert.ok(migrations.length >= 10, "Expected the repository migration set to be present.");

const versions = new Map();
const names = new Map();
const failures = [];
for (const path of migrations) {
  const filename = path.split(/[\\/]/).pop();
  const match = /^(\\d{14})_([a-z0-9]+(?:_[a-z0-9]+)*)\\.sql$/.exec(filename);
  if (!match) {
    failures.push(path + ": migration filename must use a 14-digit version and snake_case name.");
    continue;
  }
  const [, version, name] = match;
  if (versions.has(version)) failures.push(path + ": duplicate migration version also used by " + versions.get(version) + ".");
  else versions.set(version, path);
  if (names.has(name)) failures.push(path + ": duplicate migration name also used by " + names.get(name) + ".");
  else names.set(name, path);
  if (!readFileSync(path, "utf8").trim()) failures.push(path + ": migration file must not be empty.");
}

const sourceFiles = walk("scripts").filter(path => /\\.(?:mjs|js)$/.test(path));
const referenced = new Set();
for (const path of sourceFiles) {
  const source = readFileSync(path, "utf8");
  for (const match of source.matchAll(/supabase\\/migrations\\/[A-Za-z0-9_.-]+\\.sql/g)) {
    referenced.add({ path, reference: match[0] });
  }
}
for (const item of referenced) {
  if (!existsSync(item.reference)) {
    failures.push(item.path + ": references a missing migration file " + item.reference + ".");
  }
}

function validFilename(filename) {
  return /^\\d{14}_[a-z0-9]+(?:_[a-z0-9]+)*\\.sql$/.test(filename);
}
assert.equal(validFilename("20261215204704_reconcile_bounded_retention_cron_jobs.sql"), true);
assert.equal(validFilename("20261215204704_bad-name.sql"), false);
assert.equal(validFilename("202612152047_reconcile_bounded_retention_cron_jobs.sql"), false);
assert.equal(validFilename("migration_without_version.sql"), false);

assert.deepEqual(failures, [], "Migration source integrity failures:\\n" + failures.join("\\n"));
console.log("Migration source integrity audit passed (" + migrations.length + " migrations; " + referenced.size + " source references checked).");
