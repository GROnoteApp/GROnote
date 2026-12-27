import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlantLocationControls(");
const end = app.indexOf("async function fetchPlantLocationsFromCloudOrLocal()", start);
assert.ok(start >= 0 && end > start, "Plant location controls renderer must exist.");
const renderer = app.slice(start, end);
const optionsCollection = "const availableLocations = [...new Set([";
assert.equal((renderer.match(/const availableLocations = \[\.\.\.new Set\(\[/g) || []).length, 1,
  "Available plant locations must be collected once per render and reused.");
const collectionIndex = renderer.indexOf(optionsCollection);
const filterIndex = renderer.indexOf("if (filterSelect)");
const tabsIndex = renderer.indexOf("if (locationTabs)");
assert.ok(collectionIndex >= 0 && filterIndex > collectionIndex && tabsIndex > collectionIndex,
  "The shared location list must be available to both the select and tab controls.");
assert.ok(renderer.slice(filterIndex, tabsIndex).includes("availableLocations.map(location =>"),
  "The location select must use the shared location list.");
assert.ok(renderer.slice(tabsIndex).includes("...availableLocations.map(location => ({ value: location, label: location }))"),
  "The location tabs must use the same shared location list.");
assert.ok(renderer.includes("filterSelect.value = availableLocations.includes(currentFilter) ? currentFilter : '';"),
  "The selected location filter must still be preserved when available.");
console.log("Plant location options are collected once and reused by the filter select and location tabs.");
