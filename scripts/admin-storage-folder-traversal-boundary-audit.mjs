import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");

assert.ok(source.includes("const MAX_ACCOUNT_PHOTO_FOLDERS = 10_000;"),
  "Administrator Storage cleanup must cap folders visited per bucket.");
assert.ok(source.includes("const MAX_ACCOUNT_PHOTO_FOLDER_DEPTH = 20;"),
  "Administrator Storage cleanup must cap recursive folder depth.");
assert.equal((source.match(/let visitedFolders = 0;/g) || []).length, 1,
  "Folder traversal must track visited folders independently for each bucket.");
assert.ok(source.includes("const walkFolder = async (prefix: string, depth = 0): Promise<void> =>"),
  "Recursive Storage traversal must carry an explicit depth.");
assert.ok(source.includes("if (depth > MAX_ACCOUNT_PHOTO_FOLDER_DEPTH)") &&
  source.includes("throw new Error(\"Account photo cleanup exceeds the supported folder depth in \" + bucket)"),
  "Traversal must fail closed before listing a folder beyond the depth ceiling.");
assert.ok(source.includes("visitedFolders += 1;") &&
  source.includes("if (visitedFolders > MAX_ACCOUNT_PHOTO_FOLDERS)") &&
  source.includes("throw new Error(\"Account photo cleanup exceeds the supported folder count in \" + bucket)"),
  "Traversal must fail closed before listing more than the permitted number of folders.");
assert.ok(source.includes("await walkFolder(entryPath, depth + 1);"),
  "Nested folder traversal must increase depth exactly once per level.");
assert.ok(source.includes("await walkFolder(targetId);"),
  "The initial traversal must remain scoped to the target user's folder.");
assert.ok(runner.includes('"scripts/admin-storage-folder-traversal-boundary-audit.mjs"'),
  "The folder traversal boundary audit must run in the grouped security suite.");

console.log("Administrator Storage folder traversal boundary audit passed.");
