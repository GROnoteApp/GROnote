import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migrationPath = "supabase/migrations/20261215000100_reconcile_journal_photo_storage_policies.sql";
const migration = readFileSync(migrationPath, "utf8");
const normalized = migration.replace(/\s+/g, " ");
const renamePath = "supabase/migrations/20261123000100_rename_journal_photo_policies_gronote.sql";
const renameMigration = readFileSync(renamePath, "utf8");

const requirements = [
  ["keep the journal-photo bucket private", /'journal-photos', 'journal-photos', false, 10485760, array\['image\/jpeg'\]/],
  ["repair bucket settings on conflict", /on conflict \(id\) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array\['image\/jpeg'\]/],
  ["scope photo reads to the authenticated owner's first folder", /for select to authenticated using \( bucket_id = 'journal-photos' and \(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text \)/],
  ["scope photo uploads to the authenticated owner's first folder", /for insert to authenticated with check \( bucket_id = 'journal-photos' and \(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text \)/],
  ["scope photo updates on both old and new row paths", /for update to authenticated using \( bucket_id = 'journal-photos' and \(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text \) with check \( bucket_id = 'journal-photos' and \(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text \)/],
  ["scope photo deletion to the authenticated owner's first folder", /for delete to authenticated using \( bucket_id = 'journal-photos' and \(storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text \)/],
  ["retain the restrictive all-operation active-session and MFA guard", /as restrictive for all to authenticated using \(private\.gronote_session_security_ok\(\)\) with check \(private\.gronote_session_security_ok\(\)\)/]
];

const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push("Storage migration must " + label + ".");
}

const policyNames = [
  "Users can view own GROnote journal photos",
  "Users can upload own GROnote journal photos",
  "Users can update own GROnote journal photos",
  "Users can delete own GROnote journal photos"
];
for (const name of policyNames) {
  const dropCount = (migration.match(new RegExp("drop policy if exists \"" + name + "\" on storage\\.objects", "g")) || []).length;
  const createCount = (normalized.match(new RegExp("create policy \"" + name + "\" on storage\\.objects", "g")) || []).length;
  if (dropCount !== 1 || createCount !== 1) failures.push("Storage migration must recreate exactly one " + name + " policy.");
  const oldDrop = renameMigration.indexOf('drop policy if exists "' + name + '" on storage.objects;');
  const create = renameMigration.indexOf('create policy "' + name + '"');
  if (oldDrop < 0 || create < oldDrop) failures.push("Historical policy rename migration must drop " + name + " before creating it.");
}

assert.equal(/for\s+(?:all|select|insert|update|delete)\s+to\s+(?:public|anon)/i.test(migration), false,
  "Journal-photo policies must not grant browser access to public or anon roles.");
assert.equal(/create policy [^;]+\bon\s+storage\.objects\s+for\s+all\s+to\s+authenticated/i.test(migration), false,
  "Journal-photo access must not be granted by a broad permissive all-operation policy.");

// Owner-folder boundary fixtures mirror the SQL first-folder predicate.
const ownerOf = path => {
  const segments = String(path).split("/");
  return segments.length > 1 ? segments[0] : "";
};
const pathCases = [
  { user: "user-a", path: "user-a/plant-1/log-1/0.jpg", allowed: true },
  { user: "user-a", path: "user-b/plant-1/log-1/0.jpg", allowed: false },
  { user: "user-a", path: "plant-1/log-1/0.jpg", allowed: false },
  { user: "user-a", path: "/user-a/plant-1/log-1/0.jpg", allowed: false },
  { user: "user-a", path: "user-a", allowed: false }
];
for (const test of pathCases) {
  assert.equal(ownerOf(test.path) === test.user, test.allowed, "Storage owner-folder boundary self-test failed.");
}

assert.deepEqual(failures, [], "Journal-photo Storage policy violations found:\n" + failures.join("\n"));
console.log("Journal-photo Storage policy reconciliation audit passed: private JPEG-only bucket, 10 MiB limit, four owner-scoped CRUD policies, idempotent policy replacement and restrictive active-session/MFA enforcement.");
