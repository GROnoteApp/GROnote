import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const config = readFileSync("supabase/config.toml", "utf8");
const disabledGatewayJwt = [...config.matchAll(/^\[functions\.([a-z0-9-]+)\]\s*\r?\n\s*verify_jwt\s*=\s*false\s*$/gm)]
const disabledGatewayJwt = [...config.matchAll(/^\\[functions\\.([a-z0-9-]+)\\]\\s*\\r?\\n\\s*verify_jwt\\s*=\\s*false\\s*$/gm)]
  .map(match => match[1])
  .sort();

const policies = {
  "send-feed-reminders": [
    'Deno.env.get("FEED_REMINDERS_CRON_SECRET")',
    "cronSecret.length < 32",
    "isCronBearerAuthorized(req, cronSecret)"
  ],
  "govee-sensor-sampler": [
    'Deno.env.get("GOVEE_SAMPLER_CRON_SECRET")',
    "cronSecret.length < 32",
    "isCronBearerAuthorized(req, cronSecret)"
  ],
  "weekly-govee-summary": [
    'Deno.env.get("GOVEE_SUMMARY_CRON_SECRET")',
    "cronSecret.length < 32",
    "isCronBearerAuthorized(req, cronSecret)"
  ],
  "weekly-outdoor-weather": [
    'Deno.env.get("FLORA_CRON_SECRET")',
    "cronSecret.length < 32",
    "isCronBearerAuthorized(req, cronSecret)"
  ],
  "username-login": [
    "consume_edge_rate_limit",
    "auth/v1/token?grant_type=password",
    "readLimitedRequestBody"
  ],
  "username-password-reset": [
    "allowedOrigins",
    'p_key: "password-reset-ip:"',
    'p_key: "password-reset-user:"',
    "return reply({ requested: true }, 200, requestOrigin)"
  ],
  "send-app-feedback": [
    "authClient.auth.getUser(token)",
    "gronote_admin_session_is_active",
    "consume_edge_rate_limit",
    "readLimitedRequestBody"
  ]
};

const discoveredFunctions = readdirSync(functionsRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .filter(name => existsSync(join(functionsRoot, name, "index.ts")))
  .sort();

assert.ok(disabledGatewayJwt.length > 0, "At least one intentionally gateway-JWT-disabled function must be audited.");
assert.deepEqual(disabledGatewayJwt, Object.keys(policies).sort(),
  "Every verify_jwt = false endpoint must have an explicit, reviewed handler-authentication policy; unexpected entries fail closed.");

for (const name of disabledGatewayJwt) {
  const path = join(functionsRoot, name, "index.ts");
  assert.ok(discoveredFunctions.includes(name), name + " must have a deployed Edge Function entry point.");
  const source = readFileSync(path, "utf8");
  for (const requiredControl of policies[name]) {
    assert.ok(source.includes(requiredControl),
      name + " is gateway-JWT-disabled and must retain this handler-level security control: " + requiredControl);
  }
}

for (const name of discoveredFunctions) {
  const section = config.match(new RegExp("^\\[functions\\." + name + "\\]([\\s\\S]*?)(?=^\\[|$)", "m"));
  if (section && /verify_jwt\\s*=\\s*false/.test(section[1])) {
    assert.ok(Object.hasOwn(policies, name), name + " must be explicitly reviewed before gateway JWT verification is disabled.");
  }
}

console.log("Gateway JWT opt-outs passed the explicit handler-authentication policy audit (" +
  disabledGatewayJwt.length + " endpoints; " + discoveredFunctions.length + " discovered functions).");
