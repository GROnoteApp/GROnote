import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("async function fetchPlantLocationsFromCloudOrLocal()");
const end = app.indexOf("function ", start + 10);
assert.ok(start >= 0 && end > start, "Cloud growing-location fetch helper must exist.");
const source = app.slice(start, end);
assert.ok(source.includes("const nextLocations = [];") &&
  source.includes("const seenLocations = new Set();") &&
  source.includes("for (const value of cloudNames) {") &&
  source.includes("const location = String(value).trim();") &&
  source.includes("if (!location || seenLocations.has(location)) continue;") &&
  source.includes("seenLocations.add(location);") &&
  source.includes("nextLocations.push(location);") &&
  source.includes("plantLocations = nextLocations;"),
  "Cloud location names must be trimmed, deduplicated and retained in their original order with direct iteration.");
assert.ok(!source.includes("cloudNames.map(") && !source.includes("cloudNames.filter(") &&
  !source.includes("[...new Set("),
  "Cloud location normalization must not allocate chained map/filter/set arrays.");

function optimized(values) {
  const next = [];
  const seen = new Set();
  for (const value of values) {
    const location = String(value).trim();
    if (!location || seen.has(location)) continue;
    seen.add(location);
    next.push(location);
  }
  return next;
}
function legacy(values) {
  return [...new Set(values.map(value => String(value).trim()).filter(Boolean))];
}
const fixtures = [
  ["Grow Tent","Greenhouse","Grow Tent","  Front Garden  ","","   ","Back Garden"],
  [null,undefined,0,false,"0","False",""],
  [],
  ["A","a","A"," A ","B","B"]
];
for (const fixture of fixtures) assert.deepEqual(optimized(fixture),legacy(fixture));
console.log("Cloud growing-location names are normalized in one direct pass with original order and deduplication preserved.");
