import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/username-password-reset/index.ts", "utf8");
const lookup = source.indexOf("admin.auth.admin.getUserById(resetLookupUserId)");
const reset = source.indexOf("publicClient.auth.resetPasswordForEmail(resetEmail, { redirectTo })");
const knownUserFailure = source.indexOf("if (isKnownUsername && userError)");
const genericSuccess = source.lastIndexOf("return reply({ requested: true }, 200, requestOrigin)");

assert.ok(source.includes('const resetLookupUserId = usernameRow?.user_id || "00000000-0000-4000-8000-000000000001"'));
assert.ok(source.includes('const resetEmail = email || "gronote-password-reset@invalid.invalid"'));
assert.ok(lookup >= 0);
assert.ok(reset > lookup, "The reset-provider request must run after the Auth user lookup.");
assert.ok(knownUserFailure > reset, "A known-user lookup failure must be handled only after the same provider request.");
assert.ok(genericSuccess > reset);
assert.doesNotMatch(source, /if \(usernameRow\?\.user_id\)\s*\{[\s\S]*?resetPasswordForEmail/, "The reset-provider request must not be skipped for unknown usernames.");
assert.ok(source.includes('p_key: "password-reset-user:" + usernameKey'));
assert.ok(source.includes("Keep the response identical whether or not the username exists."));
console.log("Password-reset username-enumeration timing audit passed.");
