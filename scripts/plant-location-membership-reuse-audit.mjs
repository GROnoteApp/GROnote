import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const groupStart = app.indexOf("const configuredLocationSet = new Set(plantLocations);", start);
const groupEnd = app.indexOf("// Read the account-scoped equipment settings once", groupStart);
assert.ok(start >= 0 && groupStart > start && groupEnd > groupStart,
  "Active location groups must be rendered and ordered before their settings are read.");

const ordering = app.slice(groupStart, groupEnd);
assert.equal((ordering.match(/plantLocations\\.includes\\(/g) || []).length, 0,
  "Extra location groups must not repeatedly scan configured locations with Array.includes.");
assert.ok(ordering.includes("const configuredLocationSet = new Set(plantLocations);"),
  "Configured locations must be indexed once for membership checks.");
assert.ok(ordering.includes("...plantLocations.filter(location => groups.has(location))"),
  "Configured location ordering must remain unchanged.");
assert.ok(ordering.includes("...([...groups.keys()].filter(location => !configuredLocationSet.has(location)))"),
  "Unconfigured location groups must retain their existing order after configured locations.");

console.log("Plant location group ordering reuses a Set for configured-location membership.");
