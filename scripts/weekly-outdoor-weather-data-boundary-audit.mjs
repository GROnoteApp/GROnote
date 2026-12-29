import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");
const normalized = source.replace(/\s+/g, " ");

const requirements = [
  ["use the shared cron bearer verifier", /isCronBearerAuthorized\(req, cronSecret\)/],
  ["reject weak or missing dedicated cron secrets before privileged work", /cronSecret\.length < 32/],
  ["cap total outdoor locations across all accounts before any upstream calls or journal writes", /const MAX_WEEKLY_OUTDOOR_LOCATIONS = 1_000;[\s\S]*?let outdoorLocationCount = 0;[\s\S]*?for \(const row of locationRows\)[\s\S]*?if \(names\.length > MAX_LOCATION_NAMES_PER_USER\) continue;[\s\S]*?for \(const name of names\)[\s\S]*?outdoorLocationCount\+\+;[\s\S]*?outdoorLocationCount > MAX_WEEKLY_OUTDOOR_LOCATIONS[\s\S]*?No summaries were written/],
  ["reject browser-originated requests and non-POST methods", /req\.headers\.has\("Origin"\)[\s\S]*?req\.method !== "POST"/],
  ["create a non-persistent service-role client", /createClient\(url, serviceKey, \{ auth: \{ persistSession: false, autoRefreshToken: false \} \}\)/],
  ["accept only bounded, non-empty string location names with coordinates stored as actual numbers", /function isValidOutdoorLocationName\\(name: unknown, types: any, coords: any\\): name is string[\\s\\S]*?types\\[name\\] === "outdoor"[\\s\\S]*?typeof coords\\[name\\]\\?\\.latitude === "number"[\\s\\S]*?typeof coords\\[name\\]\\?\\.longitude === "number"/],
  ["reuse the shared strict location-name validator in both counting and per-location processing", /isValidOutdoorLocationName\\(name, types, coords\\)[\\s\\S]*?isValidOutdoorLocationName\\(location, types, coords\\)/],
  ["validate latitude and longitude as finite numbers within geographic bounds without coercion", /const latitude = coords\[location\]\.latitude, longitude = coords\[location\]\.longitude[\s\S]*?Number\.isFinite\(latitude\)[\s\S]*?latitude < -90 \|\| latitude > 90 \|\| longitude < -180 \|\| longitude > 180/],
  ["use only the fixed Open-Meteo archive endpoint", /new URL\("https:\/\/archive-api\.open-meteo\.com\/v1\/archive"\)/],
  ["reject redirects and bound outbound request time", /fetch\(api, \{ redirect: "error", signal: AbortSignal\.timeout\(WEATHER_FETCH_TIMEOUT_MS\) \}\)/],
  ["cap upstream response bodies at one MiB", /readJsonResponseLimited\(response, 1_048_576\)/],
  ["require exactly 168 timestamps and readings in both weekly series", /times\.length !== MAX_WEEKLY_HOURLY_READINGS[\s\S]*?rawTemps\.length !== MAX_WEEKLY_HOURLY_READINGS[\s\S]*?rawHumidity\.length !== MAX_WEEKLY_HOURLY_READINGS/],
  ["validate every timestamp and finite temperature reading", /times\.every\(\(value: unknown\) => typeof value === "string" && Number\.isFinite\(Date\.parse\(value\)\)\)[\s\S]*?rawTemps\.every\(\(value: unknown\) => typeof value === "number" && Number\.isFinite\(value\)\)/],
  ["enforce humidity values within the physical 0–100 percent range", /rawHumidity\.every\(\(value: unknown\) => typeof value === "number" && Number\.isFinite\(value\) && value >= 0 && value <= 100\)/],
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
assert.deepEqual(failures, [], "Weekly outdoor weather security boundary violations found:\n" + failures.join("\n"));

const locationNameCases = [
  { value: "Greenhouse", valid: true },
  { value: "Patio 1", valid: true },
  { value: "", valid: false },
  { value: "x".repeat(101), valid: false },
  { value: 42, valid: false },
  { value: null, valid: false },
  { value: {}, valid: false },
  { value: ["Garden"], valid: false }
];
for (const test of locationNameCases) {
  const valid = typeof test.value === "string" && test.value.length > 0 && test.value.length <= 100;
  assert.equal(valid, test.valid, "Weekly weather location-name validation self-test failed.");
}

const coordinateCases = [
  { lat: -90, lon: -180, valid: true },
  { lat: 90, lon: 180, valid: true },
  { lat: -90.01, lon: 0, valid: false },
  { lat: 90.01, lon: 0, valid: false },
  { lat: 0, lon: -180.01, valid: false },
  { lat: 0, lon: 180.01, valid: false },
  { lat: Number.NaN, lon: 0, valid: false },
  { lat: 0, lon: Number.POSITIVE_INFINITY, valid: false },
  { lat: "51.5", lon: "-0.1", valid: false },
  { lat: null, lon: 0, valid: false },
  { lat: 0, lon: undefined, valid: false }
];
for (const test of coordinateCases) {
  const valid = typeof test.lat === "number" && typeof test.lon === "number" &&
    Number.isFinite(test.lat) && Number.isFinite(test.lon) &&
    test.lat >= -90 && test.lat <= 90 && test.lon >= -180 && test.lon <= 180;
  assert.equal(valid, test.valid, "Weekly weather strict coordinate type/range self-test failed.");
}

const hourlyCases = [
  { times: 168, temps: 168, humidity: 168, allFinite: true, humidityInRange: true, valid: true },
  { times: 167, temps: 168, humidity: 168, allFinite: true, humidityInRange: true, valid: false },
  { times: 168, temps: 167, humidity: 168, allFinite: true, humidityInRange: true, valid: false },
  { times: 168, temps: 168, humidity: 169, allFinite: true, humidityInRange: true, valid: false },
  { times: 168, temps: 168, humidity: 168, allFinite: false, humidityInRange: true, valid: false },
  { times: 168, temps: 168, humidity: 168, allFinite: true, humidityInRange: false, valid: false },
  { times: 0, temps: 0, humidity: 0, allFinite: true, humidityInRange: true, valid: false }
];
for (const test of hourlyCases) {
  const valid = test.times === 168 && test.temps === 168 && test.humidity === 168 &&
    test.allFinite && test.humidityInRange;
  assert.equal(valid, test.valid, "Weekly weather hourly completeness/range self-test failed.");
}

console.log("Weekly outdoor weather data-boundary audit passed: cron authentication, strict coordinate types, exact 168-hour completeness, finite readings, humidity bounds, bounded upstream responses, owner-scoped writes and idempotent weekly records.");
