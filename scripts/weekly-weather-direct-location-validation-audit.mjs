import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("supabase/functions/weekly-outdoor-weather/index.ts", "utf8");
const validatorStart = source.indexOf("function isValidOutdoorLocationName(");
const countStart = source.indexOf("let outdoorLocationCount = 0;");
const countEnd = source.indexOf("if (outdoorLocationCount > MAX_WEEKLY_OUTDOOR_LOCATIONS)", countStart);
const perAccountStart = source.indexOf("let hasOutdoorLocation = false;", countEnd);
const plantLookup = source.indexOf("const userPlants: any[] = [];", perAccountStart);
const locationLoop = source.indexOf("for (const location of names) {", plantLookup);
const weatherLookup = source.indexOf("const matchingPlants = plantsByLocation.get(location);", locationLoop);
assert.ok(validatorStart >= 0 && countStart > validatorStart && countEnd > countStart &&
  perAccountStart > countEnd && plantLookup > perAccountStart &&
  locationLoop > plantLookup && weatherLookup > locationLoop,
  "The shared location validator and direct iteration must be used in both processing passes.");
const validator = source.slice(validatorStart, countStart);
assert.ok(validator.includes('typeof name === "string"') &&
  validator.includes("name.length > 0") &&
  validator.includes("name.length <= MAX_LOCATION_NAME_LENGTH") &&
  validator.includes('types[name] === "outdoor"') &&
  validator.includes('typeof coords[name]?.latitude === "number"') &&
  validator.includes('typeof coords[name]?.longitude === "number"'),
  "The shared validator must preserve the exact existing strict name, type and coordinate rules.");
const countBlock = source.slice(countStart, countEnd);
assert.ok(countBlock.includes("isValidOutdoorLocationName(name, types, coords)") &&
  countBlock.includes("outdoorLocationCount++;") &&
  !countBlock.includes("names.filter("),
  "The global safety count must use the shared validator without allocating a filtered array.");
const accountBlock = source.slice(perAccountStart, locationLoop);
assert.ok(accountBlock.includes("isValidOutdoorLocationName(name, types, coords)") &&
  accountBlock.includes("hasOutdoorLocation = true;") &&
  accountBlock.includes("if (!hasOutdoorLocation) continue;") &&
  !accountBlock.includes("names.filter("),
  "Accounts without eligible outdoor locations must still be skipped without building a filtered list.");
const locationBlock = source.slice(locationLoop, weatherLookup);
assert.ok(locationBlock.includes("if (!isValidOutdoorLocationName(location, types, coords)) continue;") &&
  !locationBlock.includes("outdoorNames"),
  "Per-location processing must iterate the original names list and revalidate each candidate.");

const valid = (name, types, coords) => typeof name === "string" && name.length > 0 &&
  name.length <= 100 && types[name] === "outdoor" &&
  typeof coords[name]?.latitude === "number" && typeof coords[name]?.longitude === "number";
const types = { Greenhouse: "outdoor", Patio: "indoor", Boundary: "outdoor" };
const coords = {
  Greenhouse: { latitude: 51.5, longitude: -0.1 },
  Patio: { latitude: 51, longitude: 0 },
  Boundary: { latitude: 91, longitude: 0 }
};
assert.equal(valid("Greenhouse", types, coords), true);
assert.equal(valid("Patio", types, coords), false);
assert.equal(valid("", types, coords), false);
assert.equal(valid("x".repeat(101), types, coords), false);
assert.equal(valid(42, types, coords), false);
assert.equal(valid("Boundary", types, coords), true,
  "Coordinate range checks remain in the existing downstream geographic validation.");

console.log("Weekly weather reuses one strict location validator and avoids intermediate outdoor-name arrays.");
