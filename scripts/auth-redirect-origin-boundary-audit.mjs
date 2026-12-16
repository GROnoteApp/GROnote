import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function validateRedirect(requestOrigin, requestedRedirect, marker) {
  if (typeof requestOrigin !== "string" || !requestOrigin || typeof requestedRedirect !== "string" || !requestedRedirect) return false;
  try {
    const origin = new URL(requestOrigin).origin;
    const target = new URL(requestedRedirect);
    return target.origin === origin && target.searchParams.get(marker) === "1";
  } catch {
    return false;
  }
}

const fixtures = [
  ["https://gronote.pages.dev", "https://gronote.pages.dev/?invite=1", "invite", true],
  ["https://gronote.pages.dev", "https://gronote.pages.dev/?password-recovery=1", "password-recovery", true],
  ["https://gronote.pages.dev", "https://attacker.example/?invite=1", "invite", false],
  ["https://gronote.pages.dev", "//attacker.example/?invite=1", "invite", false],
  ["https://gronote.pages.dev", "java" + "script:alert(1)?invite=1", "invite", false],
  ["https://gronote.pages.dev", "https://gronote.pages.dev.evil.example/?invite=1", "invite", false],
  ["https://gronote.pages.dev", "https://gronote.pages.dev/?invite=0", "invite", false],
  ["https://gronote.pages.dev", "https://gronote.pages.dev/?password-recovery=1", "invite", false],
  ["https://gronote.pages.dev", "https://gronote.pages.dev/?invite=1", "password-recovery", false],
  ["not an origin", "https://gronote.pages.dev/?invite=1", "invite", false],
  ["https://gronote.pages.dev", "not a URL", "invite", false],
  ["https://gronote.pages.dev", "", "invite", false],
  ["", "https://gronote.pages.dev/?invite=1", "invite", false]
];
for (const [origin, target, marker, expected] of fixtures) {
  assert.equal(validateRedirect(origin, target, marker), expected,
    "Redirect origin validation fixture failed: " + target);
}

const adminUsers = readFileSync("supabase/functions/admin-users/index.ts", "utf8");
assert.ok(adminUsers.includes('const requestOrigin = req.headers.get("origin");'),
  "Administrator invitations must bind redirects to the requesting browser origin.");
assert.ok(adminUsers.includes('const requestedRedirect = String(body.redirectTo || "");'),
  "Administrator invitation redirects must be treated as untrusted input.");
assert.ok(adminUsers.includes("const appOrigin = new URL(requestOrigin).origin;"),
  "Administrator invitation origin must be normalized before comparison.");
assert.ok(adminUsers.includes("const target = new URL(requestedRedirect);"),
  "Administrator invitation redirect must be parsed as a URL.");
assert.ok(adminUsers.includes('target.origin !== appOrigin || target.searchParams.get("invite") !== "1"'),
  "Administrator invitation redirect must match the exact origin and invitation marker.");

const passwordReset = readFileSync("supabase/functions/username-password-reset/index.ts", "utf8");
assert.ok(passwordReset.includes('const requestedRedirect = String(body?.redirectTo || "");'),
  "Password reset redirects must be treated as untrusted input.");
assert.ok(passwordReset.includes("const target = new URL(requestedRedirect);"),
  "Password reset redirect must be parsed as a URL.");
assert.ok(passwordReset.includes('target.origin !== requestOrigin || target.searchParams.get("password-recovery") !== "1"'),
  "Password reset redirect must match the validated request origin and recovery marker.");
assert.ok(passwordReset.includes("allowedOrigins"),
  "Password reset request origin must be checked against the configured application-origin allowlist.");

console.log("Authentication redirect-origin boundary audit passed (administrator invitations and username password reset; " + fixtures.length + " allow/deny fixtures).");
