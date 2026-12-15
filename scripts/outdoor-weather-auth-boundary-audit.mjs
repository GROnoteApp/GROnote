import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const weather = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");
const login = readFileSync("supabase/functions/username-login/index.ts", "utf8");
const reset = readFileSync("supabase/functions/username-password-reset/index.ts", "utf8");

// Weekly outdoor weather is a server-to-server scheduled operation. Verify
// that it authenticates before privileged reads or writes and scopes every
// plant query to the owning account.
assert.ok(weather.indexOf('if (req.headers.has("Origin"))') < weather.indexOf('const supabase = createClient'),
  "Browser-origin rejection must occur before creating the privileged client.");
assert.match(weather, /if \(req\.method !== "POST"\)/);
assert.match(weather, /Deno\.env\.get\("FLORA_CRON_SECRET"\)/);
assert.match(weather, /cronSecret\.length < 32/);
assert.match(weather, /isCronBearerAuthorized\(req, cronSecret\)/);
assert.ok(weather.indexOf("isCronBearerAuthorized(req, cronSecret)") < weather.indexOf('const supabase = createClient'),
  "Cron authorization must precede privileged database access.");
assert.match(weather, /\.from\("user_plant_locations"\)\.select\("user_id, locations"\)/);
assert.match(weather, /\.from\("plants"\)\.select\("id, name, location"\)\.eq\("user_id", row\.user_id\)/,
  "Plant lookup must be scoped to the location owner's account.");
assert.match(weather, /types\[name\] === "outdoor"/);
assert.match(weather, /latitude < -90 \|\| latitude > 90 \|\| longitude < -180 \|\| longitude > 180/);
assert.match(weather, /new URL\(/);
assert.match(weather, /new URLSearchParams\(/);
assert.match(weather, /redirect: "error"/);
assert.match(weather, /AbortSignal\.timeout\(WEATHER_FETCH_TIMEOUT_MS\)/);
assert.match(weather, /readJsonResponseLimited\(response, 1_048_576\)/);
assert.match(weather, /rawTemps\.every\(\(value: unknown\) => typeof value === "number" && Number\.isFinite\(value\)\)/);
assert.match(weather, /rawHumidity\.every\(\(value: unknown\) => typeof value === "number" && Number\.isFinite\(value\) && value >= 0 && value <= 100/);
assert.match(weather, /times\.length !== MAX_WEEKLY_HOURLY_READINGS/);
assert.match(weather, /rawTemps\.length !== MAX_WEEKLY_HOURLY_READINGS/);
assert.match(weather, /rawHumidity\.length !== MAX_WEEKLY_HOURLY_READINGS/);
assert.match(weather, /id: "weather-week-" \+ weekKey \+ "-" \+ slug\(location\) \+ "-" \+ plant\.id/);
assert.match(weather, /\.upsert\(records, \{ onConflict: "id" \}\)/,
  "Weekly weather entries must be idempotent per week, location and plant.");
assert.match(weather, /"Cache-Control": "no-store"/);
assert.match(weather, /safeErrorCode\(error\)/);
assert.doesNotMatch(weather, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:serviceKey|cronSecret|Authorization)/i);

// Username login must constrain input, rate-limit before account lookup,
// use a private username index and make the same password-grant attempt for
// known and unknown usernames.
assert.match(login, /readLimitedRequestBody\(req, 8192\)/);
assert.ok(login.includes("^[a-z0-9._-]{3,24}$"), "Login usernames must follow the documented grammar.");
assert.match(login, /password\.length > 1024/);
assert.match(login, /cf-connecting-ip/);
assert.match(login, /login-ip:/);
assert.match(login, /login-user:/);
assert.ok(login.indexOf("consume_edge_rate_limit") < login.indexOf('.from("gronote_usernames")'),
  "Login rate limits must be applied before username lookup.");
assert.ok(login.includes('.from("gronote_usernames")') && login.includes('.select("user_id")'), "Login must resolve a single user ID from the private username index.");
assert.match(login, /gronote-login@invalid\.invalid/);
assert.match(login, /redirect: "error"/);
assert.match(login, /AbortSignal\.timeout\(AUTH_FETCH_TIMEOUT_MS\)/);
assert.match(login, /readJsonResponseLimited\(authResponse, 262_144\)/);
assert.match(login, /"Cache-Control": "no-store"/);
assert.match(login, /safeErrorCode\(ipLimit\.error\)/);
assert.doesNotMatch(login, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:password|access_token|refresh_token|serviceKey)/i);

// Password reset must require the expected origin, constrain the callback
// to that same origin and recovery marker, and retain enumeration-resistant
// rate limits and a generic success response.
assert.match(reset, /if \(!requestOrigin \|\| !allowedOrigins\.has\(requestOrigin\)\)/);
assert.match(reset, /readLimitedRequestBody\(req, 8192\)/);
assert.match(reset, /password-reset-ip:/);
assert.match(reset, /password-reset-user:/);
assert.match(reset, /target\.origin !== requestOrigin/);
assert.match(reset, /target\.searchParams\.get\("password-recovery"\) !== "1"/);
assert.match(reset, /gronote-password-reset@invalid\.invalid/);
assert.match(reset, /resetPasswordForEmail\(resetEmail, \{ redirectTo \}\)/);
assert.match(reset, /return reply\(\{ requested: true \}, 200, requestOrigin\)/);
assert.match(reset, /"Cache-Control": "no-store"/);
assert.match(reset, /console\.error\("Username password reset request failed\."\)/);
assert.doesNotMatch(reset, /console\.(?:log|info|debug|warn|error)\([^\n]*(?:access_token|refresh_token|serviceKey|cronSecret|resetEmail|email)/i);

console.log("Outdoor weather, username login and password reset boundary audit passed: cron-only access, owner scoping, upstream constraints, bounded data, idempotency, input validation, rate limiting, callback origin and enumeration resistance.");
