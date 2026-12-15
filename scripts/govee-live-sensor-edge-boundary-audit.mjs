import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/govee-sensor/index.ts", "utf8");

// Browser boundary and authenticated account identity.
assert.match(source, /const allowedOrigin = "https:\/\/gronote\.pages\.dev"/);
assert.match(source, /requestOrigin && requestOrigin !== allowedOrigin/);
assert.match(source, /req\.method !== "POST"/);
assert.match(source, /authorization\.startsWith\("Bearer "\)/);
assert.match(source, /supabase\.auth\.getUser\(token\)/);
assert.match(source, /createClient\(supabaseUrl, serviceRoleKey,\s*\{\s*auth:\s*\{\s*persistSession:\s*false,\s*autoRefreshToken:\s*false/);

// Verified token claims must be supplemented by MFA and active-session checks
// before the designated sensor account can access the upstream device.
assert.match(source, /gronote_user_has_verified_mfa/);
assert.match(source, /mfaRequired === true && tokenClaims\?\.aal !== "aal2"/);
assert.match(source, /tokenClaims\?\.session_id/);
assert.match(source, /gronote_admin_session_is_active/);
assert.match(source, /activeSession !== true/);
assert.match(source, /user\.email \|\| ""\)\.trim\(\)\.toLowerCase\(\) !== ALLOWED_EMAIL/);
assert.match(source, /const DEVICE_ID = "[A-F0-9:]{17}"/);

// The authenticated owner is the only source for rate-limit identity. The
// provider key and fixed device identifier must remain server-side.
assert.match(source, /p_key: `govee-sensor:user:\$\{user\.id\}`/);
assert.match(source, /p_max_attempts: 10/);
assert.match(source, /p_window_seconds: 60/);
assert.ok(source.indexOf("consume_edge_rate_limit") < source.indexOf('Deno.env.get("GOVEE_API_KEY")'),
  "Per-account rate limiting must occur before reading the provider key.");
assert.match(source, /Deno\.env\.get\("GOVEE_API_KEY"\)/);
assert.doesNotMatch(source, /req\.json\(|readLimitedRequestBody/,
  "Callers must not supply an upstream device, SKU or provider destination.");

// Both upstream requests must reject redirects, use finite timeouts and
// parse only bounded JSON responses.
assert.equal((source.match(/\bfetch\s*\(/g) || []).length, 2);
assert.equal((source.match(/redirect: "error"/g) || []).length, 2);
assert.equal((source.match(/AbortSignal\.timeout\(GOVEE_FETCH_TIMEOUT_MS\)/g) || []).length, 2);
assert.equal((source.match(/readJsonResponseLimited\(/g) || []).length, 2);
assert.match(source, /String\(item\.sku \|\| ""\)\.toUpperCase\(\) === "H5179"/);
assert.match(source, /String\(item\.device \|\| ""\)\.toUpperCase\(\) === DEVICE_ID/);
assert.match(source, /method: "POST"/);
assert.match(source, /requestId: crypto\.randomUUID\(\)/);

// Sensor values are converted to a stable numeric representation and
// responses and diagnostics must not expose private provider details.
assert.match(source, /typeof value === "number" \? value : null/);
assert.match(source, /Number\(\(\(temperatureF - 32\) \* 5 \/ 9\)\.toFixed\(1\)\)/);
assert.match(source, /temperature,\s*humidity,\s*unit: "°C"/);
assert.match(source, /"Cache-Control": "no-store"/);
assert.match(source, /safeErrorCode\(error\)/);
assert.doesNotMatch(source, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:apiKey|serviceRoleKey|token|Authorization|response\.body)/i);

console.log("Govee live sensor Edge Function boundary audit passed: origin, verified identity, MFA, active session, owner allowlist, per-user rate limit, fixed device, bounded upstream requests and redacted diagnostics.");
