import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = readFileSync("supabase/config.toml", "utf8");
const scheduledHandlers = [
  { name: "send-feed-reminders", secret: "FEED_REMINDERS_CRON_SECRET" },
  { name: "govee-sensor-sampler", secret: "GOVEE_SAMPLER_CRON_SECRET" },
  { name: "weekly-govee-summary", secret: "GOVEE_SUMMARY_CRON_SECRET" },
  { name: "weekly-outdoor-weather", secret: "FLORA_CRON_SECRET" }
];

const invalidJsonNoStoreStatus = /jsonNoStore\(\s*\{[^{}]*\}\s*,\s*\{\s*status\s*:/;
assert.match('jsonNoStore({ error: "Unauthorized" }, { status: 401)', invalidJsonNoStoreStatus,
  "The response-status regression fixture must be detected.");

for (const { name, secret } of scheduledHandlers) {
  const path = "supabase/functions/" + name + "/index.ts";
  const source = readFileSync(path, "utf8");
  const section = config.match(new RegExp("\\[functions\\." + name + "\\]([\\s\\S]*?)(?=\\n\\[|$)"));

  assert.ok(section, name + " must have an explicit Supabase gateway configuration.");
  assert.match(section[1], /^\s*verify_jwt\s*=\s*false\s*$/m,
    name + " must explicitly document that handler-level cron authentication replaces gateway JWT verification.");
  assert.ok(source.includes('import { isCronBearerAuthorized } from "../_shared/cron-auth.js";'),
    name + " must use the shared constant-time cron bearer verifier.");
  assert.ok(source.includes('Deno.env.get("' + secret + '")'),
    name + " must load its own dedicated server-side cron secret.");
  assert.match(source, /cronSecret\.length\s*<\s*32/,
    name + " must reject missing or weak cron secrets before privileged work.");
  assert.ok(source.includes("isCronBearerAuthorized(req, cronSecret)"),
    name + " must verify the request using its dedicated cron secret.");
  assert.match(source, /if\s*\(req\.headers\.has\("Origin"\)\)/,
    name + " must reject browser-originated requests.");
  assert.match(source, /if\s*\(req\.method\s*!==\s*"POST"\)/,
    name + " must accept POST requests only.");
  assert.doesNotMatch(source, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:cronSecret|Authorization)/i,
    name + " must not write cron credentials or service-role credentials to logs.");
  assert.doesNotMatch(source, invalidJsonNoStoreStatus,
    name + " must pass a numeric HTTP status to its jsonNoStore helper.");
}

console.log("All scheduled Edge Functions passed dedicated-secret, constant-time authentication, origin, method, gateway configuration, log-privacy and response-status checks (" + scheduledHandlers.length + " handlers).");
