import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edgeFunctions = [
  "supabase/functions/admin-users/index.ts",
  "supabase/functions/govee-sensor/index.ts",
  "supabase/functions/govee-sensor-sampler/index.ts",
  "supabase/functions/send-app-feedback/index.ts",
  "supabase/functions/send-feed-reminders/index.ts",
  "supabase/functions/send-welcome-email/index.ts",
  "supabase/functions/username-login/index.ts",
  "supabase/functions/username-password-reset/index.ts",
  "supabase/functions/weekly-govee-summary/index.ts",
  "supabase/functions/weekly-outdoor-weather/index.ts"
];

const sensitiveValues = /(?:access[_-]?token|refresh[_-]?token|authorization|bearer|service[_-]?key|anon[_-]?key|api[_-]?key|password|passwd|passphrase|rawBody|requestBody|response\.text|error\.message|error\.stack|userData|usernameKey|\bemail\b|\btoken\b)/i;
const safeDynamicArguments = [
  /^safeErrorCode\([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\)$/,
  /^[A-Za-z_$][\w$]* \? safeErrorCode\([A-Za-z_$][\w$]*\) : "[A-Za-z0-9 _-]+"$/,
  /^(?:devicesResponse|stateResponse|response)\.status$/,
  /^(?:insertError|cleanupError|readError|plantsError|upsertError)\.code\s*\|\|\s*"unknown"$/,
  /^error instanceof Error \? error\.name : "unknown error"$/
];

let checked = 0;
for (const path of edgeFunctions) {
  const source = readFileSync(path, "utf8");
  for (const [index, rawLine] of source.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!/console\.(?:log|info|debug|warn|error)\s*\(/.test(line)) continue;
    checked++;
    const call = line.match(/^console\.(?:log|info|debug|warn|error)\s*\("([^"]*)"(?:,\s*(.*))?\);$/);
    assert.ok(call, path + ":" + (index + 1) + " must begin with a static message and remain on one auditable line.");
    const suffix = (call[2] || "").trim();
    assert.ok(!sensitiveValues.test(suffix), path + ":" + (index + 1) + " must not log credentials, tokens, account identifiers, request data or raw upstream errors.");
    if (suffix) {
      assert.ok(safeDynamicArguments.some(pattern => pattern.test(suffix)),
        path + ":" + (index + 1) + " contains an unapproved dynamic log argument: " + suffix);
    }
  }
}
assert.ok(checked >= 25, "The edge-function log audit should cover the expected server diagnostic surface.");
console.log("All Edge Function diagnostic logs passed the sensitive-data redaction audit (" + checked + " statements).");
