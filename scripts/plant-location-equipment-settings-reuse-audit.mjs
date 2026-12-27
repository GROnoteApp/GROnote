import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const end = app.indexOf("function createPlantPhotoFallbackElement()", start);
assert.ok(start >= 0 && end > start, "Plant collection renderer must exist.");
const renderer = app.slice(start, end);
const groupStart = renderer.indexOf("const orderedLocations = [");
const groupEnd = renderer.indexOf("if (orderedLocations.some(location => locationTypes[location] === 'outdoor'))", groupStart);
assert.ok(groupStart >= 0 && groupEnd > groupStart, "Active location groups must be rendered.");
const groupRenderer = renderer.slice(groupStart, groupEnd);
assert.equal((groupRenderer.match(/getFloraAccountItem\('flora_location_inside_options'/g) || []).length, 1,
  "Inside equipment preferences must be read once per collection render.");
assert.equal((groupRenderer.match(/getFloraAccountItem\('flora_location_equipment_names'/g) || []).length, 1,
  "Equipment display names must be read once per collection render.");
assert.ok(groupRenderer.includes("savedInsideOptions[location]"),
  "Each location must still use its own saved equipment selections.");
assert.ok(groupRenderer.includes("savedEquipmentNames[location]"),
  "Each location must still use its own saved equipment names.");
assert.ok(groupRenderer.includes("storedSelections.filter(item => typeof item === 'string' && item.includes('::'))"),
  "Legacy unqualified equipment labels must still be excluded.");
assert.ok(groupRenderer.includes("if (insideOptionsNeedSave)"),
  "Cleaned legacy selections must still be persisted.");
console.log("Plant location equipment settings are parsed once per collection render and reused across location groups.");
