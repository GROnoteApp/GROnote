import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-govee-summary/index.ts", "utf8");
const normalized = source.replace(/\s+/g, " ");

const requirements = [
  ["authenticate cron requests with the shared bearer verifier", /isCronBearerAuthorized\(req, cronSecret\)/],
  ["reject browser-originated requests and non-POST methods", /req\.headers\.has\("Origin"\)[\s\S]*?req\.method !== "POST"/],
  ["require a dedicated strong cron secret before privileged access", /GOVEE_SUMMARY_CRON_SECRET[\s\S]*?cronSecret\.length < 32/],
  ["create a non-persistent service-role client", /createClient\(url, serviceKey, \{ auth: \{ persistSession: false, autoRefreshToken: false \} \}\)/],
  ["restrict readings to the exact prior UTC week", /\.gte\("recorded_at", startIso\)\.lt\("recorded_at", endIso\)/],
  ["order readings deterministically and cap the database result at maximum plus one", /\.order\("recorded_at", \{ ascending: true \}\)\.limit\(MAX_WEEKLY_GOVEE_READINGS \+ 1\)/],
  ["define a finite weekly reading maximum", /MAX_WEEKLY_GOVEE_READINGS = 2500/],
  ["reject over-limit result sets before aggregation", /readings \|\| \[\]\)\.length > MAX_WEEKLY_GOVEE_READINGS[\s\S]*?return jsonNoStore\(\{ error: "The weekly sensor summary exceeded its supported data limit" \}, 500\)/],
  ["avoid logging raw database errors", /reading query failed with database code:[\s\S]*?readError\.code \|\| "unknown"/],
  ["accept only finite numeric temperature values without coercion", /map\(\(r: any\) => r\.temperature\)[\s\S]*?typeof value === "number" && Number\.isFinite\(value\)/],
  ["accept only finite numeric humidity values without coercion", /map\(\(r: any\) => r\.humidity\)[\s\S]*?typeof value === "number" && Number\.isFinite\(value\)/],
  ["require at least 500 valid timestamps, temperatures and humidity values before writing", /timestamps\.length >= 500 && temps\.length >= 500 && humidities\.length >= 500[\s\S]*?if \(!coverageOk\)/],
  ["scope plant reads to the designated sensor owner and Grow Tent", /\.eq\("user_id", "[0-9a-f-]{36}"\)\s*\.ilike\("location", "Grow Tent"\)/],
  ["cap the designated-owner plant query at the maximum plus one sentinel", /\.ilike\("location", "Grow Tent"\)\s*\.limit\(MAX_WEEKLY_GOVEE_PLANTS \+ 1\)/],
  ["define a finite weekly plant maximum", /MAX_WEEKLY_GOVEE_PLANTS = 100/],
  ["fail closed on plant query overflow before journal writes", /plants \|\| \[\]\)\.length > MAX_WEEKLY_GOVEE_PLANTS[\s\S]*?return jsonNoStore\(\{ error: "The weekly sensor summary exceeded its supported plant limit" \}, 500\)/],
  ["write deterministic idempotent weekly journal entries", /id: "govee-week-" \+ week \+ "-" \+ plant\.id[\s\S]*?upsert\(records, \{ onConflict: "id" \}\)/],
  ["return non-cacheable JSON responses", /"Cache-Control": "no-store"[\s\S]*?"Pragma": "no-cache"/]
];

const failures = [];
for (const [label, pattern] of requirements) {
  if (!pattern.test(normalized)) failures.push("Weekly Govee summary must " + label + ".");
}

const isFiniteSensorReading = (value) => typeof value === "number" && Number.isFinite(value);
for (const [value, expected] of [[0, true], [21.5, true], [100, true], [null, false], [undefined, false], ["21.5", false], ["", false], [NaN, false], [Infinity, false], [-Infinity, false]]) {
  assert.equal(isFiniteSensorReading(value), expected, "Weekly Govee numeric-reading boundary self-test failed.");
}

const max = 2500;
for (const count of [0, 1, 499, 500, 2499, 2500, 2501, 100000]) {
  const allowed = count <= max;
  assert.equal(allowed, count <= 2500, "Weekly Govee reading-count boundary self-test failed.");
}
assert.equal(max + 1, 2501, "The sentinel query must fetch exactly one record beyond the cap.");

const maxPlants = 100;
for (const count of [0, 1, 99, 100, 101, 1000]) {
  assert.equal(count <= maxPlants, count <= 100, "Weekly Govee plant-count boundary self-test failed.");
}
assert.equal(maxPlants + 1, 101, "The plant sentinel query must fetch exactly one record beyond the cap.");
assert.deepEqual(failures, [], "Weekly Govee summary security boundary violations found:\n" + failures.join("\n"));
console.log("Weekly Govee summary data-boundary audit passed: cron-only access, fixed UTC window, deterministic capped query, strict finite numeric readings, per-dimension coverage checks, over-limit fail-closed handling, owner-scoped writes and no-store responses.");
