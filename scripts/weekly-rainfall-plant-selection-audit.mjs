import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("async function recordWeeklyOutdoorRainfall(location)");
const end = app.indexOf("\n        function openAiGrowingGuide()", start);
assert.ok(start >= 0 && end > start, "Weekly outdoor rainfall handler must exist.");
const handler = app.slice(start, end);

const selectionStart = handler.indexOf("const rainfallMarker = 'Rainfall for ' + periodLabel;");
const selectionEnd = handler.indexOf("if (!plantsNeedingRainfall.length) return;", selectionStart);
assert.ok(selectionStart >= 0 && selectionEnd > selectionStart,
  "Plants missing the current weekly rainfall entry must be identified before the weather request.");
const selection = handler.slice(selectionStart, selectionEnd);
assert.ok(selection.includes("const plantsNeedingRainfall = [];") &&
  selection.includes("for (const plant of plants)") &&
  selection.includes("if (plant.location !== location) continue;") &&
  selection.includes("for (const log of (Array.isArray(plant.logs) ? plant.logs : []))"),
  "Outdoor plants and their existing rainfall entries must be checked in one direct pass.");
assert.ok(selection.includes("(log.type === 'Weather' || log.type === 'Rainfall')") &&
  selection.includes("String(log.text || '').includes(rainfallMarker)") &&
  selection.includes("if (!hasExistingRainfall) plantsNeedingRainfall.push(plant)"),
  "Existing Weather and Rainfall entries for the same period must still suppress duplicates.");
assert.ok(!selection.includes("plants.filter(") && !selection.includes(".every(") &&
  !selection.includes(".some("),
  "Initial weekly rainfall selection must not allocate a filtered plant array or run nested callback scans.");

assert.ok(handler.includes("for (const plant of plantsNeedingRainfall) {"),
  "Only plants missing the summary at selection time should enter the write pass.");
assert.ok(handler.includes("if (plant.logs.some(log => ['Weather', 'Rainfall'].includes(log.type) && String(log.text || '').includes('Rainfall for ' + periodLabel))) continue;"),
  "The write pass must recheck duplicates after the asynchronous weather request.");
assert.ok(handler.includes("if (currentPlant && currentPlant.location === location) renderJournalLogs(currentPlant);"),
  "The open journal must still refresh when its plant belongs to the updated location.");
assert.ok(!handler.includes("outdoorPlants.some("),
  "The open journal refresh must not rescan a temporary outdoor-plant array.");

console.log("Weekly outdoor rainfall selection identifies missing plant summaries in one pass and retains the post-fetch duplicate guard.");
