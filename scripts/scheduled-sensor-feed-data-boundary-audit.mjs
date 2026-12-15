import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const feed = readFileSync("supabase/functions/send-feed-reminders/index.ts", "utf8");
const sampler = readFileSync("supabase/functions/govee-sensor-sampler/index.ts", "utf8");
const weekly = readFileSync("supabase/functions/weekly-govee-summary/index.ts", "utf8");

// Feed reminder rows must be reconciled with the actual owning account and
// source journal entry before an email can be sent.
assert.match(feed, /\.select\("id, user_id, plant_id, log_id,[^"]*"\)[\s\S]*?\.is\("sent_at", null\)[\s\S]*?\.limit\(100\)/,
  "Feed reminder processing must select only unsent, due rows in a bounded batch.");
assert.match(feed, /\.eq\("id", reminder\.log_id\)\.eq\("plant_id", reminder\.plant_id\)[\s\S]*?\.eq\("user_id", reminder\.user_id\)\.maybeSingle\(\)/,
  "A reminder must be tied to its exact plant, user and source log.");
assert.match(feed, /feedLog\.type !== "Feed"/,
  "Only a genuine Feed journal entry may trigger a feed reminder.");
assert.match(feed, /supabase\.auth\.admin\.getUserById\(reminder\.user_id\)/,
  "The destination email must be resolved from the owning Auth account.");
assert.match(feed, /sanitizeEmailSubject[\s\S]*?replace\(\/\[\\x00-\\x1F\\x7F\]/,
  "User-controlled subject content must have header control characters removed.");
assert.match(feed, /\.replaceAll\("\{\{plant_name\}\}", safePlantName\)[\s\S]*?\.replaceAll\("\{\{feed_details\}\}", safeFeedDetails\)[\s\S]*?\.replaceAll\("\{\{scheduled_date\}\}", safeDate\)/,
  "All HTML template substitutions must use escaped values.");
assert.match(feed, /"Idempotency-Key": `feed-reminder\/\$\{reminder\.id\}\/\$\{reminder\.scheduled_at\}`/,
  "Retries of the same reminder occurrence must be idempotent.");
assert.match(feed, /redirect: "error"[\s\S]*?AbortSignal\.timeout\(RESEND_FETCH_TIMEOUT_MS\)/,
  "Email delivery must reject redirects and have a finite timeout.");
assert.match(feed, /\.eq\("id", reminder\.id\)\.is\("sent_at", null\)/,
  "Reminder state transitions must be conditional on the reminder still being unsent.");
assert.match(feed, /"Cache-Control": "no-store"/,
  "Cron responses must not be cached.");

// Sensor sampling is a server-only, authenticated operation with constrained
// upstream destinations, bounded responses and a finite retention window.
assert.match(sampler, /if \(req\.headers\.has\("Origin"\)\)/);
assert.match(sampler, /if \(req\.method !== "POST"\)/);
assert.match(sampler, /GOVEE_SAMPLER_CRON_SECRET/);
assert.match(sampler, /isCronBearerAuthorized\(req, cronSecret\)/);
assert.match(sampler, /const DEVICE_ID = "6B:42:C5:85:C5:C6:69:73"/);
assert.ok(["openapi", "api", "govee", "com"].every((part) => sampler.includes(part)) && sampler.includes("/router/api/v1/user/devices"),
  "The device-list request must use the fixed Govee host components and route.");
assert.ok(["openapi", "api", "govee", "com"].every((part) => sampler.includes(part)) && sampler.includes("/router/api/v1/device/state"),
  "The device-state request must use the fixed Govee host components and route.");
assert.equal((sampler.match(/redirect: "error"/g) || []).length, 2,
  "Both Govee requests must reject redirects.");
assert.equal((sampler.match(/AbortSignal\.timeout\(GOVEE_FETCH_TIMEOUT_MS\)/g) || []).length, 2,
  "Both Govee requests must have bounded timeouts.");
assert.equal((sampler.match(/readJsonResponseLimited\(/g) || []).length, 2,
  "Both Govee responses must be size-limited before parsing.");
assert.match(sampler, /typeof raw === "number" && Number\.isFinite\(raw\)/,
  "Sensor values must be numeric and finite before storage.");
assert.match(sampler, /56 \* 86400000/);
assert.match(sampler, /supabase\.rpc\("cleanup_govee_sensor_readings", \{\s*p_cutoff: cutoff,\s*p_batch_size: 500/,
  "Old sensor readings must be removed using the explicit cutoff and a bounded 500-row cleanup batch.");
assert.match(sampler, /console\.error\("Govee sampler failed:", error instanceof Error \? error\.name : "unknown error"\)/,
  "Sampler diagnostics must not log raw exception messages or upstream bodies.");

// Weekly summaries must use a complete, fixed UTC week and avoid creating
// misleading journal entries when coverage is incomplete.
assert.match(weekly, /\.gte\("recorded_at", startIso\)\.lt\("recorded_at", endIso\)/,
  "Weekly aggregation must be constrained to the exact prior UTC week.");
assert.match(weekly, /\.eq\("device_id", "6B:42:C5:85:C5:C6:69:73"\)/,
  "Weekly aggregation must include readings only from the configured H5179 device.");
assert.match(weekly, /timestamps\.length >= 500 && temps\.length >= 500 && humidities\.length >= 500/);
assert.match(weekly, /typeof value === "number" && Number\.isFinite\(value\)/,
  "Weekly temperature and humidity values must be finite numbers without coercion.");
assert.match(weekly, /30 \* 60000/);
assert.match(weekly, /if \(!coverageOk\)/,
  "Incomplete coverage must prevent summary journal writes.");
assert.match(weekly, /\.eq\("user_id", "[0-9a-f-]{36}"\)/,
  "Weekly journal writes must be restricted to the explicitly designated sensor owner.");
assert.match(weekly, /\.ilike\("location", "Grow Tent"\)/);
assert.match(weekly, /id: "govee-week-" \+ week \+ "-" \+ plant\.id/);
assert.match(weekly, /\.upsert\(records, \{ onConflict: "id" \}\)/,
  "Weekly journal writes must be idempotent for each plant and ISO week.");
assert.match(weekly, /if \(req\.headers\.has\("Origin"\)\)/);
assert.match(weekly, /isCronBearerAuthorized\(req, cronSecret\)/);

console.log("Scheduled feed and Govee data-boundary audit passed: ownership, source-log verification, safe email rendering, idempotent delivery, cron-only access, upstream constraints, numeric validation, retention and weekly coverage.");
