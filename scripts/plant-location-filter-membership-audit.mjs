import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function setPlantLocationFilter(location)");
const end = app.indexOf("\n        function renderPlantLocationControls(", start);
assert.ok(start >= 0 && end > start, "Plant location filter handler must exist.");
const handler = app.slice(start, end);

assert.ok(handler.includes("const selected = String(location || '');"),
  "The requested filter value must retain its string normalization.");
assert.ok(handler.includes("plantLocations.includes(selected)") &&
  handler.includes("plants.some(plant => plant.location === selected)"),
  "Configured and plant-record locations must both remain valid filter choices.");
assert.ok(handler.includes("window.groSelectedPlantLocation = isAvailable ? selected : '';"),
  "Unavailable selections must still clear the active filter.");
assert.ok(handler.includes("if (filterSelect) filterSelect.value = window.groSelectedPlantLocation;") &&
  handler.includes("renderPlantLocationControls();") &&
  handler.includes("renderPlants();"),
  "The filter select, location controls and plant list must still refresh.");
assert.ok(!handler.includes("new Set(") && !handler.includes("plants.map(") &&
  !handler.includes(".filter("),
  "Filter selection must not allocate a combined location array just to test membership.");

console.log("Plant location filter validation checks membership directly without temporary arrays.");
