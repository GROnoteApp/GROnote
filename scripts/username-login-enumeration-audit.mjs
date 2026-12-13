import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/username-login/index.ts", "utf8");
const lookup = source.indexOf("admin.auth.admin.getUserById(authLookupUserId)");
const passwordGrant = source.indexOf('fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`');
assert.ok(source.includes('const authLookupUserId = usernameRow?.user_id || "00000000-0000-4000-8000-000000000001"'));
assert.ok(source.includes('let email = "gronote-login@invalid.invalid"'));
assert.ok(lookup >= 0);
assert.ok(passwordGrant > lookup, "The password grant must run after the Auth user lookup for every username.");
assert.doesNotMatch(source, /if \(usernameRow\?\.user_id\)\s*\{[\s\S]*?getUserById/, "Unknown usernames must not skip the Auth user lookup.");
assert.ok(source.includes("if (!authResponse.ok || !authData.access_token || !authData.refresh_token)"));
assert.ok(source.includes("Invalid username or password."));
console.log("Username-login enumeration timing audit passed.");
