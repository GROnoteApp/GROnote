import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("let locationMarkup = '';");
const end = app.indexOf("if (insideOptionsNeedSave)", start);
assert.ok(start >= 0 && end > start, "Active Growing Location renderer must exist.");
const renderer = app.slice(start, end);

assert.ok(renderer.includes("for (let locationIndex = 0; locationIndex < orderedLocations.length; locationIndex++) {") &&
  renderer.includes("const location = orderedLocations[locationIndex];"),
  "Location groups must retain configured order and their stable weather index.");
assert.ok(!renderer.includes("orderedLocations.map(") && renderer.includes("locationMarkup += `") &&
  renderer.includes("container.innerHTML = locationMarkup;"),
  "Location section markup must be assembled directly without a mapped output array.");
assert.ok(renderer.includes("for (const item of selectedEquipmentLabels) {") &&
  renderer.includes("equipmentPillsMarkup += '<span"),
  "Equipment pills must be rendered directly in their existing sorted order.");
assert.ok(!renderer.includes("selectedEquipmentLabels.map("),
  "Equipment pill rendering must not allocate a mapped HTML array.");
assert.ok(renderer.includes("for (const plant of cards) {") &&
  renderer.includes("cardsMarkup += cardMarkup(plant, location, !activeGrid);"),
  "Plant cards must retain the group's precomputed grid/list view.");
assert.ok(!renderer.includes("cards.map("),
  "Location plant cards must not allocate a mapped HTML array.");
assert.ok(renderer.includes("const activeGrid = getLocationPlantView(location) === 'grid';") &&
  renderer.includes("const showOutdoorWeather = locationHeaderWeatherVisible && isOutdoor && showLocationDetails;"),
  "Per-location view and weather visibility must still be resolved once per group.");
assert.ok(renderer.includes("let plantCount = 0;") && renderer.includes("plantCount += Math.max(0, Number(plant.quantity) || 0);") &&
  !renderer.includes("cards.reduce("),
  "Plant quantities must be counted directly without a reduction callback.");

console.log("Active Growing Location groups, equipment pills and plant cards render through direct loops.");
