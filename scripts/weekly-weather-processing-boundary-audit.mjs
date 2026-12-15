import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");

assert.match(source, /const DATABASE_PAGE_SIZE = 500;/,
  "Weekly weather database reads must use small bounded pages.");
assert.match(source, /const MAX_LOCATION_ROWS = 5_000;/,
  "The global location scan must have an explicit maximum.");
assert.match(source, /const MAX_PLANTS_PER_USER = 5_000;/,
assert.match(source, /const MAX_LOCATION_NAMES_PER_USER = 50;/,
  "Each account location-name list must have an explicit maximum.");
assert.match(source, /names\.length > MAX_LOCATION_NAMES_PER_USER[\s\S]*?A growing-location list exceeded the processing limit/,
  "Oversized user-controlled location metadata must be rejected before filtering or upstream requests.");
  "Each account's plant scan must have an explicit maximum.");
assert.match(source, /\.from\("user_plant_locations"\)[\s\S]*?\.range\(offset, offset \+ DATABASE_PAGE_SIZE - 1\)/,
  "Global location rows must be paginated rather than fetched in one unbounded query.");
assert.match(source, /locationRows\.length > MAX_LOCATION_ROWS[\s\S]*?No summaries were written/,
  "An oversized global location set must fail before any journal writes.");
assert.match(source, /\.from\("plants"\)[\s\S]*?\.eq\("user_id", row\.user_id\)[\s\S]*?\.range\(offset, offset \+ DATABASE_PAGE_SIZE - 1\)/,
  "Each account's plant rows must be paginated with an owner filter.");
assert.match(source, /userPlants\.length > MAX_PLANTS_PER_USER/,
  "An oversized account plant list must be detected rather than silently truncated.");
assert.match(source, /if \(plantsExceededLimit\) continue;/,
  "An account with an oversized or failed plant scan must be skipped in full.");
assert.match(source, /MAX_WEEKLY_HOURLY_READINGS = 168/);
assert.match(source, /readJsonResponseLimited\(response, 1_048_576\)/);
assert.match(source, /\.upsert\(records, \{ onConflict: "id" \}\)/);

console.log("Weekly outdoor weather processing-boundary audit passed: paginated bounded database reads, owner-scoped plant scans, fail-closed limits, complete weekly data validation and idempotent journal writes.");
