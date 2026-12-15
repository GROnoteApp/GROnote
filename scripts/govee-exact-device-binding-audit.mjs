import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const live = readFileSync("supabase/functions/govee-sensor/index.ts", "utf8");
const sampler = readFileSync("supabase/functions/govee-sensor-sampler/index.ts", "utf8");

assert.ok(live.includes('const DEVICE_ID = "6B:42:C5:85:C5:C6:69:73";'),
  "Live sensor reads must retain the configured device identity.");
assert.ok(live.includes('String(item.sku || "").toUpperCase() === "H5179"') &&
  live.includes('String(item.device || "").toUpperCase() === DEVICE_ID'),
  "Live reads must match both the expected H5179 SKU and exact configured device ID.");
assert.ok(sampler.includes('const DEVICE_ID = "6B:42:C5:85:C5:C6:69:73";') &&
  sampler.includes('String(item.sku || "").toUpperCase() === "H5179"') &&
  sampler.includes('String(item.device || "").toUpperCase() === DEVICE_ID'),
  "Scheduled sampling must match both the expected H5179 SKU and exact configured device ID.");

const liveLookup = live.slice(live.indexOf("const devices = devicesResult?.data;"), live.indexOf('if (!device?.sku)'));
const samplerLookup = sampler.slice(sampler.indexOf("const devices = Array.isArray(devicesResult?.data)"), sampler.indexOf('if (!device?.sku'));
assert.ok(liveLookup.includes("devices.find") && !/\|\|\s*devices\.find/.test(liveLookup),
  "Live sensor selection must not fall back to another device of the same SKU.");
assert.ok(samplerLookup.includes("devices.find") && !/\|\|\s*devices\.find/.test(samplerLookup),
  "Scheduled sampling must not fall back to another device of the same SKU.");
assert.ok(live.includes("if (!device?.sku)") && sampler.includes("if (!device?.sku || !device?.device)"),
  "Both endpoints must fail closed when the configured sensor is not found.");

assert.ok(live.includes('typeof value === "number" && Number.isFinite(value)'),
  "Live sensor values must reject NaN and infinite readings.");
assert.ok(sampler.includes('typeof raw === "number" && Number.isFinite(raw)'),
  "Scheduled sensor values must reject NaN and infinite readings.");
for (const [name, source] of [["live", live], ["sampler", sampler]]) {
  assert.ok(source.includes("humidity < 0 || humidity > 100"),
    name + " readings must reject humidity outside the physical percentage range.");
}
const validHumidity = value => Number.isFinite(value) && value >= 0 && value <= 100;
for (const value of [0, 35.5, 100]) assert.equal(validHumidity(value), true);
for (const value of [-0.1, 100.1, NaN, Infinity, -Infinity]) assert.equal(validHumidity(value), false);

console.log("Govee device identity and sensor-reading validation audit passed.");
