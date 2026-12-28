import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("// The Compost bin is grouped by each plant's sowing year, newest year first.");
const end = app.indexOf("const groups = new Map();", start);
assert.ok(start >= 0 && end > start, "Compost and active plant group renderers must be present.");
const compost = app.slice(start, end);

assert.ok(compost.includes("for (const plant of filtered) {") && !compost.includes("filtered.forEach("),
  "Compost grouping must iterate filtered plants without allocating a callback.");
assert.ok(compost.includes("const orderedYears = [...yearGroups.keys()].sort("),
  "Compost years must remain ordered newest first.");
assert.ok(compost.includes("for (const year of orderedYears) {") && !compost.includes("orderedYears.map("),
  "Compost sections must be appended directly without a mapped output array.");
assert.ok(compost.includes("for (const plant of cards) {") && !compost.includes("cards.map("),
  "Plant cards must be appended directly without a mapped card array.");
assert.ok(compost.includes("cardsMarkup += cardMarkup(plant, (plant.location || '').trim(), true);"),
  "Each composted plant must keep its existing card renderer and list-view override.");
assert.ok(compost.includes("archiveMarkup += `") && compost.includes("container.innerHTML = archiveMarkup;"),
  "The completed compost sections must be assigned to the collection container.");
assert.ok(compost.includes("compostArchivedAtSortKeyByPlant.get(b)") &&
  compost.includes("compostArchivedAtSortKeyByPlant.get(a)"),
  "Compost plants must retain their cached archive-date sort order.");
assert.ok(compost.includes("escapeHtml(year)") &&
  compost.includes("${cards.length} ${cards.length === 1 ? 'plant' : 'plants'}"),
  "Compost headings must retain escaped years and accurate plant counts.");

console.log("Compost archive sections render in direct loops without map-created HTML arrays.");
