import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");
const maxPages = source.match(/const MAX_AUTH_USER_PAGES = (\d+);/);
assert.ok(maxPages, "Administrator Auth pagination must declare an explicit page ceiling.");
assert.equal(Number(maxPages[1]), 50, "The page ceiling must cap Auth scans at 10,000 accounts.");
assert.equal((source.match(/while \(page <= MAX_AUTH_USER_PAGES\)/g) || []).length, 2,
  "Both email deletion and account listing must use the bounded pagination loop.");
assert.equal((source.match(/admin\.auth\.admin\.listUsers\(\{ page, perPage: 200 \}\)/g) || []).length, 2,
  "Both administrator scans must retain the explicit 200-user page size.");
assert.equal((source.match(/let usersExhausted = false;/g) || []).length, 2,
  "Each scan must track whether Auth pagination reached its actual end.");
assert.equal((source.match(/if \(!usersExhausted\)/g) || []).length, 2,
  "Each scan must fail closed when the page ceiling is reached before exhaustion.");
assert.ok(source.includes("Account directory exceeds the supported search limit") &&
  source.includes("Account directory exceeds the supported listing limit") &&
  (source.match(/\}, 503\);/g) || []).length >= 2,
  "Both incomplete scans must return temporary-unavailable responses rather than false negatives or partial lists.");
assert.ok(source.includes("if (match) return await deleteAccountById(match.id);"),
  "Email deletion must still delete a matching account immediately, including on the final permitted page.");
assert.ok(source.includes("if (data.users.length < 200)") &&
  source.includes("usersExhausted = true;"),
  "Only a short page may mark the Auth directory as exhausted.");
assert.ok(runner.includes('"scripts/admin-users-auth-pagination-boundary-audit.mjs"'),
  "The pagination boundary audit must run in the grouped security audit suite.");
console.log("Administrator Auth pagination boundary audit passed.");
