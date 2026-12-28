import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const groupStart = app.indexOf("const orderedLocations = [", start);
const groupEnd = app.indexOf("if (orderedLocations.some(location => locationTypes[location] === 'outdoor'))", groupStart);
assert.ok(start >= 0 && groupStart > start && groupEnd > groupStart, "Active location groups must be rendered.");
const groupRenderer = app.slice(groupStart, groupEnd);
assert.equal((groupRenderer.match(/getFloraAccountItem\('flora_location_inside_options'/g) || []).length, 1,
  "Inside equipment preferences must be read once per collection render.");
assert.equal((groupRenderer.match(/getFloraAccountItem\('flora_location_equipment_names'/g) || []).length, 1,
  "Equipment display names must be read once per collection render.");
assert.ok(groupRenderer.includes("savedInsideOptions[location]"),
  "Each location must still use its own saved equipment selections.");
assert.ok(groupRenderer.includes("savedEquipmentNames[location]"),
  "Each location must still use its own saved equipment names.");
assert.ok(groupRenderer.includes("const selectedLocationEquipment = [];") &&
  groupRenderer.includes("const selectedEquipmentLabels = [];") &&
  groupRenderer.includes("for (const item of storedSelections) {"),
  "Equipment selections and visible labels must be prepared together in one pass.");
assert.ok(groupRenderer.includes("if (typeof item !== 'string' || !item.includes('::')) continue;"),
  "Legacy unqualified equipment labels must still be excluded.");
assert.ok(groupRenderer.includes("item.slice(item.indexOf('::') + 2)"),
  "Fallback equipment labels must preserve the full text after the first section delimiter.");
assert.ok(groupRenderer.includes("String(label).trim().toLowerCase() === 'thermometer'"),
  "Thermometer labels must remain excluded from equipment pills.");
assert.ok(groupRenderer.includes("selectedEquipmentLabels.sort((a, b) => String(a).trim().length - String(b).trim().length)"),
  "Equipment labels must retain their shortest-first ordering.");
assert.ok(!groupRenderer.includes("storedSelections.filter(") &&
  !groupRenderer.includes("selectedLocationEquipment.map(") &&
  !groupRenderer.includes(".filter(label =>") &&
  !groupRenderer.includes("item.split('::').slice(1).join('::')"),
  "Equipment labels must not use chained intermediate arrays.");
assert.ok(groupRenderer.includes("if (insideOptionsNeedSave)"),
  "Cleaned legacy selections must still be persisted.");
console.log("Plant location equipment settings are parsed once per collection render and reused across location groups.");
