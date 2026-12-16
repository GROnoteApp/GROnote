import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function inspectStoragePagination(source) {
  const failures = [];
  if (!/const MAX_ACCOUNT_PHOTO_OBJECTS = 10_000;/.test(source) ||
      !/paths\.length >= MAX_ACCOUNT_PHOTO_OBJECTS/.test(source)) {
    failures.push("Storage object accumulation must retain its per-bucket hard limit.");
  }
  if (!/const MAX_ACCOUNT_PHOTO_FOLDERS = 10_000;/.test(source) ||
      !/visitedFolders > MAX_ACCOUNT_PHOTO_FOLDERS/.test(source)) {
    failures.push("Storage folder traversal must retain its per-bucket hard limit.");
  }
  if (!/const MAX_ACCOUNT_PHOTO_FOLDER_DEPTH = 20;/.test(source) ||
      !/depth > MAX_ACCOUNT_PHOTO_FOLDER_DEPTH/.test(source)) {
    failures.push("Storage recursion must retain its explicit depth ceiling.");
  }
  if (!/let offset = 0;/.test(source) ||
      !/const pageSize = 100;/.test(source) ||
      !/limit: pageSize,\s*offset,/.test(source)) {
    failures.push("Storage listing must use a fixed page size and explicit offset pagination.");
  }
  if (!/while \(true\) \{[\s\S]*?storage\.list\(prefix, \{[\s\S]*?limit: pageSize,\s*offset,/.test(source)) {
    failures.push("Storage listing must paginate repeatedly rather than silently truncate a folder.");
  }
  if (!/if \(!entries \|\| entries\.length === 0\) break;/.test(source)) {
    failures.push("Storage pagination must stop safely when a page is empty.");
  }
  if (!/if \(entries\.length < pageSize\) break;/.test(source)) {
    failures.push("Storage pagination must stop after the final partial page.");
  }
  if (!/offset \+= entries\.length;/.test(source)) {
    failures.push("Storage pagination must advance by the number of returned entries.");
  }
  if (!/sortBy: \{ column: "name", order: "asc" \}/.test(source)) {
    failures.push("Storage pagination must retain deterministic ordering.");
  }
  if (!/if \(listError\) throw/.test(source) ||
      !/if \(storageError\) throw/.test(source)) {
    failures.push("Storage list and removal errors must fail closed.");
  }
  return failures;
}

const valid = [
  "const MAX_ACCOUNT_PHOTO_OBJECTS = 10_000;",
  "const MAX_ACCOUNT_PHOTO_FOLDERS = 10_000;",
  "const MAX_ACCOUNT_PHOTO_FOLDER_DEPTH = 20;",
  "if (depth > MAX_ACCOUNT_PHOTO_FOLDER_DEPTH) throw new Error('depth');",
  "if (visitedFolders > MAX_ACCOUNT_PHOTO_FOLDERS) throw new Error('folders');",
  "if (paths.length >= MAX_ACCOUNT_PHOTO_OBJECTS) throw new Error('objects');",
  "let offset = 0;",
  "const pageSize = 100;",
  "while (true) {",
  "  const { data: entries, error: listError } = await storage.list(prefix, {",
  "    limit: pageSize,",
  "    offset,",
  '    sortBy: { column: "name", order: "asc" }',
  "  });",
  "  if (listError) throw listError;",
  "  if (!entries || entries.length === 0) break;",
  "  if (entries.length < pageSize) break;",
  "  offset += entries.length;",
  "}",
  "if (storageError) throw storageError;"
].join("\n");

assert.deepEqual(inspectStoragePagination(valid), [], "Valid bounded pagination fixture must pass.");
assert.ok(inspectStoragePagination(valid.replace("const pageSize = 100;", "const pageSize = 1000000;")).some(x => x.includes("fixed page size")),
  "Unbounded page size must fail.");
assert.ok(inspectStoragePagination(valid.replace("offset += entries.length;", "offset = 0;")).some(x => x.includes("advance")),
  "Non-advancing pagination must fail.");
assert.ok(inspectStoragePagination(valid.replace("if (entries.length < pageSize) break;", "if (entries.length < 0) break;")).some(x => x.includes("final partial page")),
  "Missing partial-page termination must fail.");
assert.ok(inspectStoragePagination(valid.replace("const MAX_ACCOUNT_PHOTO_FOLDER_DEPTH = 20;", "const MAX_ACCOUNT_PHOTO_FOLDER_DEPTH = 2000000;")).some(x => x.includes("depth ceiling")),
  "Excessive recursion depth must fail.");
assert.ok(inspectStoragePagination(valid.replace("if (paths.length >= MAX_ACCOUNT_PHOTO_OBJECTS)", "if (paths.length > MAX_ACCOUNT_PHOTO_OBJECTS")).some(x => x.includes("object accumulation")),
  "Unbounded object accumulation must fail.");

const source = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
const failures = inspectStoragePagination(source);
assert.deepEqual(failures, [], "Administrator Storage pagination audit failed.\n" + failures.join("\n"));
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");
assert.ok(runner.includes('"scripts/admin-storage-pagination-bounds-audit.mjs"'),
  "Storage pagination bounds audit must run in the grouped security audit suite.");

console.log("Administrator Storage pagination bounds audit passed (100-item pages; deterministic offset progression; bounded objects, folders and recursion; fail-closed errors).");
