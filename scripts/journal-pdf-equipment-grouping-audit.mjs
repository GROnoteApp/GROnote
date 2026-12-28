import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function downloadPlantJournalPDF(plantId)");
const end = app.indexOf("\n        function", start + 1);
assert.ok(start >= 0 && end > start, "Plant journal PDF generator must exist.");
const pdf = app.slice(start, end);
const groupingStart = pdf.indexOf("const equipmentNamesByCategory = new Map();");
const groupingEnd = pdf.indexOf("const equipmentGroups = equipmentGroupMarkup.join('');", groupingStart);
assert.ok(groupingStart >= 0 && groupingEnd > groupingStart,
  "PDF equipment grouping must use a shared category index and one markup pass.");
const grouping = pdf.slice(groupingStart, groupingEnd);

assert.ok(grouping.includes("for (const item of locationEquipmentSelections)") &&
  grouping.includes("equipmentNamesByCategory.get(item.category)") &&
  grouping.includes("equipmentNamesByCategory.set(item.category, names)") &&
  grouping.includes("names.push(esc(item.name))"),
  "Equipment names must be grouped in their original order by first-seen category.");
assert.ok(grouping.includes("for (const [category, names] of equipmentNamesByCategory)") &&
  grouping.includes("equipmentGroupMarkup.push("),
  "Each category must produce one output group in Map insertion order.");
assert.ok(!grouping.includes("new Set(") && !grouping.includes("locationEquipmentSelections.filter(") &&
  !grouping.includes("locationEquipmentSelections.map("),
  "PDF equipment grouping must not repeatedly rescan the selection list or create intermediate category arrays.");
assert.ok(pdf.includes("equipmentGroups ? '<div class=\"equipment-list\">' + equipmentGroups"),
  "The generated grouped equipment markup must remain in the plant journal PDF.");

console.log("Plant journal PDF equipment is grouped in one indexed pass while preserving category and item order.");
