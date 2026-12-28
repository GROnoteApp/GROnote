import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function renderPlants()");
const end = app.indexOf("// Delegate Growing Locations controls", start);
assert.ok(start >= 0 && end > start, "Plant collection renderer must exist.");
const render = app.slice(start, end);

const cacheStart = render.indexOf("const compostYearByPlant = new Map();");
const cacheEnd = render.indexOf("const tipDismissed =", cacheStart);
assert.ok(cacheStart >= 0 && cacheEnd > cacheStart,
  "Compost metadata and active-plant presence must be prepared before the journal tip is rendered.");
const preparation = render.slice(cacheStart, cacheEnd);
assert.ok(preparation.includes("const journalTip = document.getElementById('plants-journal-tip');") &&
  preparation.includes("let hasActivePlants = false;"),
  "The journal tip element and active-plant state must be prepared once.");
assert.ok(preparation.includes("if (archiveView === 'archived') {") &&
  preparation.includes("for (const plant of plants)") &&
  preparation.includes("if (!plant.archivedAt) {") &&
  preparation.includes("hasActivePlants = true;") &&
  preparation.includes("compostArchivedAtSortKeyByPlant.set(plant, String(plant.archivedAt || ''));") &&
  preparation.includes("compostYearByPlant.set(plant,"),
  "The Compost view must collect active-plant presence and archive metadata in the same direct pass.");
assert.ok(preparation.includes("} else if (journalTip) {") &&
  preparation.includes("hasActivePlants = true;") &&
  preparation.includes("break;"),
  "The active view must retain an early-exit scan for the optional journal tip.");
assert.ok(!preparation.includes("plants.forEach(") && !preparation.includes("plants.some("),
  "Plant presence and Compost metadata must not require callback-based scans.");
assert.ok(render.includes("journalTip.classList.toggle('hidden', archiveView !== 'active' || !hasActivePlants || tipDismissed);"),
  "The journal tip must retain its original visibility conditions.");

console.log("Compost metadata and active-plant tip state share a single preparation pass in the Compost view.");
