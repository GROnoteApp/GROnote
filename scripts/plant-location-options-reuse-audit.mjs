import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlantLocationControls(");
const end = app.indexOf("async function fetchPlantLocationsFromCloudOrLocal()", start);
assert.ok(start >= 0 && end > start, "Plant location controls renderer must exist.");
const renderer = app.slice(start, end);
const collectionStart = renderer.indexOf("const availableLocations = [];");
const collectionEnd = renderer.indexOf("if (filterSelect)", collectionStart);
assert.ok(collectionStart >= 0 && collectionEnd > collectionStart,
  "Available plant locations must be prepared once before both selectors.");
const aggregation = renderer.slice(collectionStart, collectionEnd);
for (const expected of [
  "const seenAvailableLocations = new Set();",
  "const addAvailableLocation = value => {",
  "const location = String(value || '').trim();",
  "if (!location || seenAvailableLocations.has(location)) return;",
  "seenAvailableLocations.add(location);",
  "availableLocations.push(location);",
  "for (const location of (Array.isArray(plantLocations) ? plantLocations : [])) {",
  "for (const plant of plants) {",
  "addAvailableLocation(plant.location);"
]) assert.ok(aggregation.includes(expected), "Location aggregation must preserve: " + expected);
assert.ok(!aggregation.includes("plantLocations.map(") && !aggregation.includes("plants.map(") &&
  !aggregation.includes(".filter(") && !aggregation.includes("...new Set(["),
  "Available locations must not be assembled through intermediate spread, map or filter arrays.");
const filterIndex = renderer.indexOf("if (filterSelect)");
const tabsIndex = renderer.indexOf("if (locationTabs)");
assert.ok(collectionStart < filterIndex && filterIndex < tabsIndex,
  "The shared location list must be available to both the select and tab controls.");
assert.ok(renderer.slice(filterIndex, tabsIndex).includes("availableLocations.map(location =>"),
  "The location select must use the shared location list.");
assert.ok(renderer.slice(tabsIndex).includes("...availableLocations.map(location => ({ value: location, label: location }))"),
  "The location tabs must use the same shared location list.");
assert.ok(renderer.includes("filterSelect.value = availableLocations.includes(currentFilter) ? currentFilter : '';"),
  "The selected location filter must still be preserved when available.");
console.log("Plant location options are normalized, deduplicated once and reused by the filter select and location tabs.");
