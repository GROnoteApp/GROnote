import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const groupStart = app.indexOf("const configuredLocationSet = new Set(plantLocations);", start);
const groupEnd = app.indexOf("// Read the account-scoped equipment settings once", groupStart);
assert.ok(start >= 0 && groupStart > start && groupEnd > groupStart,
  "Active location groups must be rendered and ordered before their settings are read.");

const ordering = app.slice(groupStart, groupEnd);
assert.equal((ordering.match(/plantLocations\.includes\(/g) || []).length, 0,
  "Extra location groups must not repeatedly scan configured locations with Array.includes.");
assert.ok(ordering.includes("const configuredLocationSet = new Set(plantLocations);"),
  "Configured locations must be indexed once for membership checks.");
assert.ok(ordering.includes("for (const location of plantLocations) {") &&
  ordering.includes("if (!groups.has(location)) continue;") && ordering.includes("orderedLocations.push(location);"),
  "Configured location ordering must remain unchanged without an intermediate filter array.");
assert.ok(ordering.includes("for (const location of groups.keys()) {") &&
  ordering.includes("if (configuredLocationSet.has(location)) continue;") && ordering.includes("orderedLocations.push(location);"),
  "Unconfigured location groups must retain their existing order after configured locations.");
assert.ok(ordering.includes("let hasOutdoorLocation = false;") &&
  (ordering.match(/if \(locationTypes\[location\] === 'outdoor'\) hasOutdoorLocation = true;/g) || []).length === 2,
  "Outdoor-location presence must be tracked during ordering.");
assert.ok(!ordering.includes("orderedLocations.some("), "Outdoor locations must not require a second membership scan.");
assert.ok(!ordering.includes(".filter(") && !ordering.includes("...groups.keys()"),
  "Location ordering must not allocate temporary filter or spread arrays.");

console.log("Plant location group ordering reuses a Set for configured-location membership.");
