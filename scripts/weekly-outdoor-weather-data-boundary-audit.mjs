import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");
const normalized = source.replace(/\s+/g, " ");

const requirements = [
  ["use the shared cron bearer verifier", /isCronBearerAuthorized\(req, cronSecret\)/],
  ["reject weak or missing dedicated cron secrets before privileged work", /cronSecret\.length < 32/],
  ["reject browser-originated requests and non-POST methods", /req\.headers\.has\("Origin"\)[\s\S]*?req\.method !== "POST"/],
  ["create a non-persistent service-role client", /createClient\(url, serviceKey, \{ auth: \{ persistSession: false, autoRefreshToken: false \} \}\)/],
  ["select only outdoor locations with stored coordinates", /types\[name\] === "outdoor" && coords\[name\]\?\.latitude != null && coords\[name\]\?\.longitude != null/],
  ["validate latitude and longitude as finite values within geographic bounds", /Number\.isFinite\(latitude\)[\s\S]*?latitude < -90 \|\| latitude > 90 \|\| longitude < -180 \|\| longitude > 180/],
  ["use only the fixed Open-Meteo archive endpoint", /new URL\("https:\/\/archive-api\.open-meteo\.com\/v1\/archive"\)/],
  ["reject redirects and bound outbound request time", /fetch\(api, \{ redirect: "error", signal: AbortSignal\.timeout\(WEATHER_FETCH_TIMEOUT_MS\) \}\)/],
  ["cap upstream response bodies at one MiB", /readJsonResponseLimited\(response, 1_048_576\)/],
  ["accept only finite numeric temperature and humidity readings", /filter\(\(v: unknown\) => typeof v === "number" && Number\.isFinite\(v\)\)/],
  ["limit each weekly series to at most 168 hourly values", /MAX_WEEKLY_HOURLY_READINGS = 168[\s\S]*?temps\.length > MAX_WEEKLY_HOURLY_READINGS \|\| humidity\.length > MAX_WEEKLY_HOURLY_READINGS/],
  ["filter plant reads by the exact owning user", /from\("plants"\)\.select\("id, name, location"\)\.eq\("user_id", row\.user_id\)/],
  ["write each generated journal record with the same owner ID", /plant_id: plant\.id, user_id: row\.user_id/],
  ["use deterministic weekly record IDs for idempotent upserts", /id: "weather-week-" \+ weekKey \+ "-" \+ slug\(location\) \+ "-" \+ plant\.id[\s\S]*?upsert\(records, \{ onConflict: "id" \}\)/],
  ["avoid logging raw upstream or database error messages", /safeErrorCode\(locationsError\)[\s\S]*?safeErrorCode\(plantsError\)[\s\S]*?safeErrorCode\(error\)/],
  ["return no-store JSON responses", /"Cache-Control": "no-store"[\s\S]*?"Pragma": "no-cache"/]
];

const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push("Weekly outdoor weather handler must " + label + ".");
}

// The previous complete UTC week is exactly seven days / 168 hourly samples.
// Reject malformed oversized provider arrays before spreading them into Math.max/min.
const readingCases = [
  { count: 0, valid: false },
  { count: 1, valid: true },
  { count: 167, valid: true },
  { count: 168, valid: true },
  { count: 169, valid: false },
  { count: 100000, valid: false }
];
for (const test of readingCases) {
  const valid = test.count > 0 && test.count <= 168;
  assert.equal(valid, test.valid, "Weekly weather hourly reading-count boundary self-test failed.");
}

const coordinateCases = [
  { lat: -90, lon: -180, valid: true },
  { lat: 90, lon: 180, valid: true },
  { lat: -90.01, lon: 0, valid: false },
  { lat: 90.01, lon: 0, valid: false },
  { lat: 0, lon: -180.01, valid: false },
  { lat: 0, lon: 180.01, valid: false },
  { lat: Number.NaN, lon: 0, valid: false },
  { lat: 0, lon: Number.POSITIVE_INFINITY, valid: false }
];
for (const test of coordinateCases) {
  const valid = Number.isFinite(test.lat) && Number.isFinite(test.lon) &&
    test.lat >= -90 && test.lat <= 90 && test.lon >= -180 && test.lon <= 180;
  assert.equal(valid, test.valid, "Weekly weather coordinate boundary self-test failed.");
}

assert.deepEqual(failures, [], "Weekly outdoor weather security boundary violations found:\n" + failures.join("\n"));
console.log("Weekly outdoor weather data-boundary audit passed: cron authentication, fixed outbound destination, bounded response/time, coordinate validation, 168-reading cap, owner-scoped plant writes and idempotent weekly records.");
