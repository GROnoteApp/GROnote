import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const live = readFileSync("supabase/functions/govee-sensor/index.ts", "utf8");
const sampler = readFileSync("supabase/functions/govee-sensor-sampler/index.ts", "utf8");

assert.ok(live.includes('const DEVICE_ID = "D4:13:68:66:A0:3A";'),
  "Live sensor reads must retain the configured device identity.");
assert.ok(live.includes('String(item.sku || "").toUpperCase() === "H5179"') &&
  live.includes('String(item.device || "").toUpperCase() === DEVICE_ID'),
  "Live reads must match both the expected H5179 SKU and exact configured device ID.");
assert.ok(sampler.includes('const DEVICE_MAC = "D4:13:68:66:A0:3A";') &&
  sampler.includes('String(item.sku || "").toUpperCase() === "H5179"') &&
  sampler.includes('String(item.device || "").toUpperCase() === DEVICE_MAC'),
  "Scheduled sampling must match both the expected H5179 SKU and exact configured device ID.");

const liveLookup = live.slice(live.indexOf("const devices = devicesResult?.data;"), live.indexOf('if (!device?.sku)'));
const samplerLookup = sampler.slice(sampler.indexOf("const devices = Array.isArray(devicesResult?.data)"), sampler.indexOf('if (!device?.sku'));
assert.ok(liveLookup.includes("devices.find") && !/\|\|\s*devices\.find/.test(liveLookup),
  "Live sensor selection must not fall back to another device of the same SKU.");
assert.ok(samplerLookup.includes("devices.find") && !/\|\|\s*devices\.find/.test(samplerLookup),
  "Scheduled sampling must not fall back to another device of the same SKU.");
assert.ok(live.includes("if (!device?.sku)") && sampler.includes("if (!device?.sku || !device?.device)"),
  "Both endpoints must fail closed when the configured sensor is not found.");

console.log("Govee exact-device binding audit passed.");
