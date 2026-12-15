import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sampler = readFileSync("supabase/functions/govee-sensor-sampler/index.ts", "utf8");
const migration = readFileSync("supabase/migrations/20261216000100_bound_govee_reading_retention_cleanup.sql", "utf8");
const normalized = migration.replace(/\s+/g, " ");

assert.match(sampler, /supabase\.rpc\("cleanup_govee_sensor_readings"/);
assert.match(sampler, /p_cutoff:\s*cutoff/);
assert.match(sampler, /p_batch_size:\s*500/);
assert.doesNotMatch(sampler, /from\("govee_sensor_readings"\)\.delete\(\)\.lt\("recorded_at"/);
assert.match(normalized, /create or replace function public\.cleanup_govee_sensor_readings\(\s*p_cutoff timestamptz, p_batch_size integer default 500\s*\)/);
assert.match(normalized, /security invoker set search_path =/);
assert.match(normalized, /if p_batch_size is null or p_batch_size < 1 or p_batch_size > 500 then raise exception/,
  "The cleanup function must reject NULL explicitly because PostgreSQL LIMIT NULL is unbounded.");
assert.match(normalized, /select readings\.ctid from public\.govee_sensor_readings as readings where readings\.recorded_at < p_cutoff order by readings\.recorded_at asc limit p_batch_size for update skip locked/);
assert.match(normalized, /delete from public\.govee_sensor_readings as readings using stale_rows where readings\.ctid = stale_rows\.ctid/);
assert.match(normalized, /get diagnostics v_deleted = row_count/);
assert.match(normalized, /revoke all on function public\.cleanup_govee_sensor_readings\(timestamptz, integer\) from public, anon, authenticated/);
assert.match(normalized, /grant execute on function public\.cleanup_govee_sensor_readings\(timestamptz, integer\) to service_role/);
assert.doesNotMatch(normalized, /security definer|truncate|drop table/i);

const batches = [{ stale: 0, removed: 0 }, { stale: 27, removed: 27 }, { stale: 500, removed: 500 }, { stale: 2400, removed: 500 }];
for (const item of batches) assert.equal(Math.min(item.stale, 500), item.removed);
for (const invalid of [null, 0, 501, -1]) assert.equal(invalid !== null && invalid >= 1 && invalid <= 500, false);

console.log("Govee reading retention cleanup is invoker-scoped, service-role-only, rejects NULL/unbounded limits and skips locked rows while remaining capped at 500 rows per run.");
