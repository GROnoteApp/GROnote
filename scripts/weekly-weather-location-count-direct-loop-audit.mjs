import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");
const start = source.indexOf("let outdoorLocationCount = 0;");
const end = source.indexOf("if (outdoorLocationCount > MAX_WEEKLY_OUTDOOR_LOCATIONS)", start);
assert.ok(start >= 0 && end > start, "The bounded outdoor-location count must be prepared before the limit guard.");
const block = source.slice(start, end);
assert.ok(block.includes("for (const row of locationRows) {") &&
  block.includes("if (names.length > MAX_LOCATION_NAMES_PER_USER) continue;") &&
  block.includes("for (const name of names) {") &&
  block.includes("outdoorLocationCount++;"),
  "Eligible outdoor locations must be counted with nested direct loops.");
assert.ok(block.includes('typeof name !== "string"') &&
  block.includes("name.length === 0") &&
  block.includes("name.length > MAX_LOCATION_NAME_LENGTH") &&
  block.includes('types[name] !== "outdoor"') &&
  block.includes('typeof coords[name]?.latitude !== "number"') &&
  block.includes('typeof coords[name]?.longitude !== "number"'),
  "The count must preserve strict name, outdoor-type and numeric-coordinate validation.");
assert.ok(!block.includes("locationRows.reduce(") && !block.includes("names.filter("),
  "The global location count must not allocate a filtered array or use a reduction callback.");

const directCount = rows => {
  let count = 0;
  for (const row of rows) {
    const settings = row.locations && !Array.isArray(row.locations) ? row.locations : {};
    const names = Array.isArray(settings.names) ? settings.names : [];
    if (names.length > 50) continue;
    const types = settings.types || {};
    const coords = settings.coordinates || {};
    for (const name of names) {
      if (typeof name !== "string" || name.length === 0 || name.length > 100 ||
          types[name] !== "outdoor" ||
          typeof coords[name]?.latitude !== "number" ||
          typeof coords[name]?.longitude !== "number") continue;
      count++;
    }
  }
  return count;
};
const referenceCount = rows => rows.reduce((total, row) => {
  const settings = row.locations && !Array.isArray(row.locations) ? row.locations : {};
  const names = Array.isArray(settings.names) ? settings.names : [];
  if (names.length > 50) return total;
  const types = settings.types || {};
  const coords = settings.coordinates || {};
  return total + names.filter(name =>
    typeof name === "string" && name.length > 0 && name.length <= 100 &&
    types[name] === "outdoor" &&
    typeof coords[name]?.latitude === "number" &&
    typeof coords[name]?.longitude === "number"
  ).length;
}, 0);
const sampleRows = [
  { locations: { names: ["Greenhouse", "Patio", "", 12, "x".repeat(101)], types: { Greenhouse: "outdoor", Patio: "indoor" }, coordinates: { Greenhouse: { latitude: 51.5, longitude: -0.1 }, Patio: { latitude: 51, longitude: 0 } } } },
  { locations: { names: Array.from({ length: 51 }, (_, i) => "Outdoor " + i), types: {}, coordinates: {} } },
  { locations: ["legacy", "shape"] },
  { locations: { names: ["Valid"], types: { Valid: "outdoor" }, coordinates: { Valid: { latitude: "51.5", longitude: -0.1 } } } }
];
assert.equal(directCount(sampleRows), referenceCount(sampleRows),
  "Direct counting must match the previous bounded filter/reduce result.");

console.log("Weekly outdoor location totals are counted directly without intermediate filtered arrays.");
