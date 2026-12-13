import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const endpoints = [
  {
    path: "supabase/functions/username-login/index.ts",
    allowedDiagnostics: [
      /^console\\.error\\("Username login configuration is missing required Supabase environment variables\."\\);$/,
      /^console\\.error\\("Login IP rate-limit check failed\\. Error code:", safeErrorCode\\(ipLimit\\.error\\)\\);$/,
      /^console\\.error\\("Login username rate-limit check failed\\. Error code:", safeErrorCode\\(usernameLimit\\.error\\)\\);$/,
      /^console\\.error\\("Username lookup failed\\. Error code:", safeErrorCode\\(lookupError\\)\\);$/,
      /^console\\.error\\("Username sign-in failed\\. Error code\\/type:", safeErrorCode\\(error\\)\\);$/
    ]
  },
  {
    path: "supabase/functions/username-password-reset/index.ts",
    allowedDiagnostics: [
      /^console\\.error\\("Password reset configuration is missing required Supabase environment variables\\."\\);$/,
      /^console\\.error\\("Username password reset request failed\\."\\);$/
    ]
  }
];

const sensitiveLogTerms = /(?:password|access[_-]?token|refresh[_-]?token|authorization|bearer|service[_-]?role|anon[_-]?key|email|usernameKey|userData|rawBody|response\\.text|error\\.message)/i;

for (const endpoint of endpoints) {
  const source = readFileSync(endpoint.path, "utf8");
  const logLines = source.split(/\\r?\\n/).map(line => line.trim()).filter(line => /console\\.(?:log|info|debug|warn|error)\\s*\\(/.test(line));
  assert.ok(logLines.length > 0, endpoint.path + " should have reviewed diagnostic statements.");
  for (const line of logLines) {
    assert.ok(
      endpoint.allowedDiagnostics.some(pattern => pattern.test(line)),
      endpoint.path + " contains an unapproved diagnostic statement: " + line
    );
    assert.doesNotMatch(line, sensitiveLogTerms, endpoint.path + " must not log credentials, account identifiers, request bodies or raw upstream errors.");
  }
}

const login = readFileSync("supabase/functions/username-login/index.ts", "utf8");
const reset = readFileSync("supabase/functions/username-password-reset/index.ts", "utf8");
assert.ok(login.includes("safeErrorCode(error)"), "Login failures must be reduced to a validated error code or generic error type.");
assert.ok(!login.includes("console.error(\"Username sign-in failed.\", error)"), "Login must not log raw exception objects.");
assert.ok(reset.includes('console.error("Username password reset request failed.");'), "Password-reset failures must use a generic server-side diagnostic.");
assert.ok(!reset.includes("console.error(\"Username password reset request failed:\", error)"), "Password reset must not log raw provider or database exceptions.");

console.log("Authentication diagnostic redaction audit passed.");
